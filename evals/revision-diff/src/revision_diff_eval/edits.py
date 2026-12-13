from __future__ import annotations

import ctypes
import math
import re
from collections.abc import Callable
from collections.abc import Iterator
from dataclasses import dataclass
from io import BytesIO

import pypdfium2 as pdfium
from pypdfium2 import raw

PT_PER_MM = 72 / 25.4
TRAILER_ID = re.compile(rb"/ID\[<([0-9A-Fa-f]+)><[0-9A-Fa-f]+>\]")
TEXT, PATH = raw.FPDF_PAGEOBJ_TEXT, raw.FPDF_PAGEOBJ_PATH
Share = tuple[float, float, float, float]
PdfBox = tuple[float, float, float, float]


class EditError(ValueError): ...


@dataclass(frozen=True)
class Changed:
    before: Share | None
    after: Share | None


def text_of(obj: pdfium.PdfObject, textpage: pdfium.PdfTextPage) -> str:
    size = raw.FPDFTextObj_GetText(obj.raw, textpage.raw, None, 0)
    if size <= 2:
        return ""
    buffer = (ctypes.c_ushort * (size // 2))()
    raw.FPDFTextObj_GetText(obj.raw, textpage.raw, buffer, size)
    return bytes(buffer)[: size - 2].decode("utf-16-le")


def _union(boxes: list[PdfBox]) -> PdfBox | None:
    if not boxes:
        return None
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)


def _stroke_only(obj: pdfium.PdfObject) -> bool:
    fill, stroke = ctypes.c_int(), ctypes.c_int()
    if not raw.FPDFPath_GetDrawMode(obj.raw, ctypes.byref(fill), ctypes.byref(stroke)):
        return False
    return fill.value == raw.FPDF_FILLMODE_NONE and bool(stroke.value)


@dataclass
class Page:
    document: pdfium.PdfDocument
    page: pdfium.PdfPage

    def objects(self) -> list[pdfium.PdfObject]:
        return list(self.page.get_objects(max_depth=0))

    def box(self) -> PdfBox:
        return self.page.get_cropbox()

    def share(self, box: PdfBox) -> Share:
        left, bottom, right, top = self.box()
        width, height = right - left, top - bottom
        x0, y0, x1, y1 = box
        return (
            round((x0 - left) / width, 5),
            round((top - y1) / height, 5),
            round((x1 - x0) / width, 5),
            round((y1 - y0) / height, 5),
        )

    def pdf_box(self, share: Share) -> PdfBox:
        left, bottom, right, top = self.box()
        width, height = right - left, top - bottom
        x, y, w, h = share
        return left + x * width, top - (y + h) * height, left + (x + w) * width, top - y * height

    def pdf_point(self, x: float, y: float) -> tuple[float, float]:
        left, bottom, right, top = self.box()
        return left + x * (right - left), top - y * (top - bottom)

    def inside(self, region: Share, kinds: tuple[int, ...] = (TEXT, PATH)) -> list[pdfium.PdfObject]:
        x0, y0, x1, y1 = self.pdf_box(region)
        return [
            obj
            for obj in self.objects()
            if obj.type in kinds and (b := obj.get_bounds())[0] >= x0 and b[1] >= y0 and b[2] <= x1 and b[3] <= y1
        ]

    def texts(self, region: Share | None = None) -> Iterator[tuple[pdfium.PdfObject, str]]:
        textpage = self.page.get_textpage()
        found = self.inside(region, (TEXT,)) if region else [o for o in self.objects() if o.type == TEXT]
        for obj in found:
            yield obj, text_of(obj, textpage)


@dataclass
class Plan:
    document: pdfium.PdfDocument
    opened: dict[int, Page]

    @classmethod
    def open(cls, pdf: bytes) -> Plan:
        return cls(pdfium.PdfDocument(one_stream_per_page(pdf)), {})

    def __len__(self) -> int:
        return len(self.document)

    def page(self, number: int) -> Page:
        if number not in self.opened:
            self.opened[number] = Page(self.document, self.document[number - 1])
        return self.opened[number]

    def save(self) -> bytes:
        placed = {number: _text_quads(self.page(number)) for number in range(1, len(self) + 1)}
        written = self._written()
        again = Plan.open(written)
        if not any([again._put_texts_back(number, quads) for number, quads in placed.items()]):
            return written
        rewritten = again._written()
        check = Plan.open(rewritten)
        for number, quads in placed.items():
            if check._put_texts_back(number, quads):
                raise EditError(f"page {number}: pdfium writes its texts elsewhere than they were")
        return rewritten

    def _written(self) -> bytes:
        for number in range(1, len(self) + 1):
            self.page(number).page.gen_content()
        out = BytesIO()
        self.document.save(out)
        return TRAILER_ID.sub(lambda found: b"/ID[<%s><%s>]" % (found[1], found[1]), out.getvalue())

    def _put_texts_back(self, number: int, quads: list[Quad]) -> bool:
        texts = [obj for obj in self.page(number).objects() if obj.type == TEXT]
        if len(texts) != len(quads):
            raise EditError(f"page {number}: {len(quads)} texts became {len(texts)} in writing")
        moved = False
        for obj, quad in zip(texts, quads, strict=True):
            now = obj.get_quad_points()
            if _same_place(now, quad):
                continue
            obj.transform(_affine(now, quad))
            moved = True
        return moved


Quad = tuple[tuple[float, float], ...]
QUAD_TOLERANCE_PT = 0.25


def _same_place(now: Quad, was: Quad) -> bool:
    if math.dist(now[0], was[0]) > QUAD_TOLERANCE_PT:
        return False
    turned = math.atan2(now[1][1] - now[0][1], now[1][0] - now[0][0]) - math.atan2(
        was[1][1] - was[0][1], was[1][0] - was[0][0]
    )
    return abs((turned + math.pi) % math.tau - math.pi) < 0.01


def _text_quads(page: Page) -> list[Quad]:
    return [tuple(obj.get_quad_points()) for obj in page.objects() if obj.type == TEXT]


def _affine(source: Quad, target: Quad) -> pdfium.PdfMatrix:
    (x0, y0), (x1, y1), _, (x3, y3) = source
    (u0, v0), (u1, v1), _, (u3, v3) = target
    det = (x1 - x0) * (y3 - y0) - (x3 - x0) * (y1 - y0)
    if abs(det) < 1e-9:
        return pdfium.PdfMatrix(1, 0, 0, 1, u0 - x0, v0 - y0)
    a = ((u1 - u0) * (y3 - y0) - (u3 - u0) * (y1 - y0)) / det
    c = ((u3 - u0) * (x1 - x0) - (u1 - u0) * (x3 - x0)) / det
    b = ((v1 - v0) * (y3 - y0) - (v3 - v0) * (y1 - y0)) / det
    d = ((v3 - v0) * (x1 - x0) - (v1 - v0) * (x3 - x0)) / det
    return pdfium.PdfMatrix(a, b, c, d, u0 - a * x0 - c * y0, v0 - b * x0 - d * y0)


def _streams(pdf: bytes) -> list[int]:
    from pdfminer.pdfdocument import PDFDocument
    from pdfminer.pdfpage import PDFPage
    from pdfminer.pdfparser import PDFParser

    pages = PDFPage.create_pages(PDFDocument(PDFParser(BytesIO(pdf))))
    return [len(page.contents) if isinstance(page.contents, list) else 1 for page in pages]


def one_stream_per_page(pdf: bytes) -> bytes:
    if all(count == 1 for count in _streams(pdf)):
        return pdf
    import pikepdf

    with pikepdf.open(BytesIO(pdf)) as document:
        for page in document.pages:
            page.contents_coalesce()
        out = BytesIO()
        document.save(out, deterministic_id=True)
        return out.getvalue()


def _wide(text: str) -> ctypes.Array[ctypes.c_ushort]:
    encoded = (text + "\0").encode("utf-16-le")
    return (ctypes.c_ushort * (len(encoded) // 2)).from_buffer_copy(encoded)


def _bounds(objects: list[pdfium.PdfObject]) -> PdfBox | None:
    return _union([obj.get_bounds() for obj in objects])


def _one_text(page: Page, text: str, region: Share | None) -> pdfium.PdfObject:
    found = [obj for obj, said in page.texts(region) if said.strip() == text]
    if len(found) != 1:
        raise EditError(f"{len(found)} text objects read {text!r} in {region}; name a region that holds exactly one")
    return found[0]


def move(page: Page, region: Share, dx_mm: float, dy_mm: float, kinds: tuple[int, ...] = (PATH,)) -> Changed:
    found = page.inside(region, kinds)
    if not found:
        raise EditError(f"nothing to move in {region}")
    before = _bounds(found)
    for obj in found:
        obj.transform(pdfium.PdfMatrix().translate(dx_mm * PT_PER_MM, -dy_mm * PT_PER_MM))
    after = _bounds(found)
    assert before is not None and after is not None
    return Changed(page.share(before), page.share(after))


def retext(page: Page, text: str, new: str, region: Share | None = None) -> Changed:
    obj = _one_text(page, text, region)
    before = obj.get_bounds()
    if not raw.FPDFText_SetText(obj.raw, _wide(new)):  # FPDF_WIDESTRING: UTF-16LE
        raise EditError(f"pdfium refused the text {new!r}")
    textpage = page.page.get_textpage()
    if text_of(obj, textpage).strip() != new:
        raise EditError(f"{text!r} could not be set to {new!r}: its font lacks a glyph")
    return Changed(page.share(before), page.share(obj.get_bounds()))


def remove(page: Page, region: Share, kinds: tuple[int, ...] = (PATH,)) -> Changed:
    found = page.inside(region, kinds)
    if not found:
        raise EditError(f"nothing to remove in {region}")
    before = _bounds(found)
    for obj in found:
        page.page.remove_obj(obj)
    assert before is not None
    return Changed(page.share(before), None)


def _font(page: Page, name: str = "Helvetica") -> raw.FPDF_FONT:
    return raw.FPDFText_LoadStandardFont(page.document.raw, name.encode("ascii"))


def add_text(page: Page, text: str, at: tuple[float, float], size_pt: float, angle_deg: float = 0.0) -> Changed:
    obj_raw = raw.FPDFPageObj_CreateTextObj(page.document.raw, _font(page), size_pt)
    if not raw.FPDFText_SetText(obj_raw, _wide(text)):
        raise EditError(f"pdfium refused the text {text!r}")
    obj = pdfium.PdfObject(obj_raw, pdf=page.document)
    x, y = page.pdf_point(*at)
    matrix = pdfium.PdfMatrix().rotate(angle_deg).translate(x, y)
    obj.set_matrix(matrix)
    raw.FPDFPageObj_SetFillColor(obj_raw, 0, 0, 0, 255)
    page.page.insert_obj(obj)
    return Changed(None, page.share(obj.get_bounds()))


def add_stamp(page: Page, lines: tuple[str, ...], at: tuple[float, float], size_pt: float) -> Changed:
    step = size_pt * 1.4 / (page.box()[3] - page.box()[1])
    boxes = [add_text(page, line, (at[0], at[1] + index * step), size_pt).after for index, line in enumerate(lines)]
    shares = [box for box in boxes if box is not None]
    x0, y0 = min(b[0] for b in shares), min(b[1] for b in shares)
    x1, y1 = max(b[0] + b[2] for b in shares), max(b[1] + b[3] for b in shares)
    return Changed(None, (round(x0, 5), round(y0, 5), round(x1 - x0, 5), round(y1 - y0, 5)))


def _path(
    page: Page, start: tuple[float, float], draw: Callable[[raw.FPDF_PAGEOBJECT], None], width_pt: float
) -> pdfium.PdfObject:
    obj_raw = raw.FPDFPageObj_CreateNewPath(*start)
    draw(obj_raw)
    raw.FPDFPath_SetDrawMode(obj_raw, raw.FPDF_FILLMODE_NONE, True)
    raw.FPDFPageObj_SetStrokeColor(obj_raw, 0, 0, 0, 255)
    raw.FPDFPageObj_SetStrokeWidth(obj_raw, width_pt)
    obj = pdfium.PdfObject(obj_raw, pdf=page.document)
    page.page.insert_obj(obj)
    return obj


_KAPPA = 0.5522847498


def add_swing(
    page: Page, hinge: tuple[float, float], radius_mm: float, start_deg: float, width_pt: float = 0.3
) -> Changed:
    cx, cy = page.pdf_point(*hinge)
    r = radius_mm * PT_PER_MM
    a0, a1 = math.radians(start_deg), math.radians(start_deg + 90)

    def at(angle: float, scale: float = 1.0) -> tuple[float, float]:
        return cx + scale * r * math.cos(angle), cy + scale * r * math.sin(angle)

    def draw(path: raw.FPDF_PAGEOBJECT) -> None:
        start, end = at(a0), at(a1)
        raw.FPDFPath_LineTo(path, *start)
        c1 = (start[0] - _KAPPA * r * math.sin(a0), start[1] + _KAPPA * r * math.cos(a0))
        c2 = (end[0] + _KAPPA * r * math.sin(a1), end[1] - _KAPPA * r * math.cos(a1))
        raw.FPDFPath_BezierTo(path, *c1, *c2, *end)

    obj = _path(page, (cx, cy), draw, width_pt)
    return Changed(None, page.share(obj.get_bounds()))


def _page_point(matrix: pdfium.PdfMatrix, x: float, y: float) -> tuple[float, float]:
    return matrix.on_point(x, y)


def _inverse(matrix: pdfium.PdfMatrix) -> Callable[[float, float], tuple[float, float]]:
    a, b, c, d, e, f = matrix.get()
    det = a * d - b * c

    def back(x: float, y: float) -> tuple[float, float]:
        x, y = x - e, y - f
        return (d * x - c * y) / det, (a * y - b * x) / det

    return back


def _draw_mode(obj: pdfium.PdfObject) -> tuple[int, bool]:
    fill, stroke = ctypes.c_int(), ctypes.c_int()
    raw.FPDFPath_GetDrawMode(obj.raw, ctypes.byref(fill), ctypes.byref(stroke))
    return fill.value, bool(stroke.value)


def _copy_fill(source: pdfium.PdfObject, target: raw.FPDF_PAGEOBJECT) -> None:
    r, g, b, a = (ctypes.c_uint() for _ in range(4))
    if raw.FPDFPageObj_GetFillColor(source.raw, *(ctypes.byref(v) for v in (r, g, b, a))):
        raw.FPDFPageObj_SetFillColor(target, r.value, g.value, b.value, a.value)


def move_points(page: Page, region: Share, dx_mm: float, dy_mm: float) -> Changed:
    x0, y0, x1, y1 = page.pdf_box(region)
    dx, dy = dx_mm * PT_PER_MM, -dy_mm * PT_PER_MM
    before, after = [], []
    for index, obj in enumerate(page.objects()):
        if obj.type != PATH or _clipped(obj):
            continue
        matrix = obj.get_matrix()
        inverse = _inverse(matrix)
        segments = _segments(obj)
        shown = [_page_point(matrix, x, y) for _, x, y, _ in segments]
        hit = [x0 <= px <= x1 and y0 <= py <= y1 for px, py in shown]
        if not any(hit):
            continue
        moved = [
            inverse(px + dx, py + dy) if inside else (x, y)
            for (px, py), inside, (_, x, y, _) in zip(shown, hit, segments, strict=True)
        ]
        before += [(px, py, px, py) for (px, py), inside in zip(shown, hit, strict=True) if inside]
        after += [(px + dx, py + dy, px + dx, py + dy) for (px, py), inside in zip(shown, hit, strict=True) if inside]
        path = raw.FPDFPageObj_CreateNewPath(*moved[0])
        for (kind, _, _, closed), point in zip(segments[1:], moved[1:], strict=True):
            if kind == raw.FPDF_SEGMENT_MOVETO:
                raw.FPDFPath_MoveTo(path, *point)
            elif kind == raw.FPDF_SEGMENT_LINETO:
                raw.FPDFPath_LineTo(path, *point)
            if closed:
                raw.FPDFPath_Close(path)
        if any(kind == raw.FPDF_SEGMENT_BEZIERTO for kind, _, _, _ in segments):
            raise EditError("move_points does not rewrite curves; move the whole object instead")
        fill, stroke = _draw_mode(obj)
        raw.FPDFPath_SetDrawMode(path, fill, stroke)
        _copy_style(obj, path)
        _copy_fill(obj, path)
        twin = pdfium.PdfObject(path, pdf=page.document)
        twin.set_matrix(matrix)
        _replace(page, index, obj, twin)
    if not before:
        raise EditError(f"no path point in {region}")
    old, new = _union(before), _union(after)
    assert old is not None and new is not None
    return Changed(page.share(old), page.share(new))


def reorder(page: Page) -> None:
    objects = page.objects()
    runs, start = [], None
    for index, obj in enumerate([*objects, None]):
        stroke = obj is not None and obj.type == PATH and _stroke_only(obj)
        if stroke and start is None:
            start = index
        elif not stroke and start is not None:
            runs.append((start, index))
            start = None
    for start, stop in runs:
        run = objects[start:stop]
        for obj in run:
            page.page.remove_obj(obj)
        for offset, obj in enumerate(reversed(run)):
            _put(page, obj, start + offset)


def _clipped(obj: pdfium.PdfObject) -> bool:
    clip = raw.FPDFPageObj_GetClipPath(obj.raw)
    return bool(clip) and raw.FPDFClipPath_CountPaths(clip) > 0


def _segments(obj: pdfium.PdfObject) -> list[tuple[int, float, float, bool]]:
    out = []
    for index in range(raw.FPDFPath_CountSegments(obj.raw)):
        segment = raw.FPDFPath_GetPathSegment(obj.raw, index)
        x, y = ctypes.c_float(), ctypes.c_float()
        raw.FPDFPathSegment_GetPoint(segment, ctypes.byref(x), ctypes.byref(y))
        kind = raw.FPDFPathSegment_GetType(segment)
        out.append((kind, x.value, y.value, bool(raw.FPDFPathSegment_GetClose(segment))))
    return out


def _copy_style(source: pdfium.PdfObject, target: raw.FPDF_PAGEOBJECT) -> None:
    r, g, b, a = (ctypes.c_uint() for _ in range(4))
    raw.FPDFPageObj_GetStrokeColor(source.raw, *(ctypes.byref(v) for v in (r, g, b, a)))
    raw.FPDFPageObj_SetStrokeColor(target, r.value, g.value, b.value, a.value)
    width = ctypes.c_float()
    raw.FPDFPageObj_GetStrokeWidth(source.raw, ctypes.byref(width))
    raw.FPDFPageObj_SetStrokeWidth(target, width.value)
    raw.FPDFPageObj_SetLineCap(target, raw.FPDFPageObj_GetLineCap(source.raw))
    raw.FPDFPageObj_SetLineJoin(target, raw.FPDFPageObj_GetLineJoin(source.raw))
    count = raw.FPDFPageObj_GetDashCount(source.raw)
    if count > 0:
        dashes = (ctypes.c_float * count)()
        raw.FPDFPageObj_GetDashArray(source.raw, dashes, count)
        raw.FPDFPageObj_SetDashArray(target, dashes, count, raw.FPDFPageObj_GetDashPhase(source.raw))


def _split(page: Page, obj: pdfium.PdfObject) -> pdfium.PdfObject | None:
    if obj.type != PATH or not _stroke_only(obj) or _clipped(obj):
        return None
    segments = _segments(obj)
    if not segments or any(kind == raw.FPDF_SEGMENT_BEZIERTO for kind, _, _, _ in segments):
        return None
    path = raw.FPDFPageObj_CreateNewPath(segments[0][1], segments[0][2])
    last = segments[0][1:3]
    for kind, x, y, closed in segments[1:]:
        if kind == raw.FPDF_SEGMENT_MOVETO:
            raw.FPDFPath_MoveTo(path, x, y)
        else:
            raw.FPDFPath_LineTo(path, (last[0] + x) / 2, (last[1] + y) / 2)
            raw.FPDFPath_LineTo(path, x, y)
        if closed:
            raw.FPDFPath_Close(path)
        last = (x, y)
    raw.FPDFPath_SetDrawMode(path, raw.FPDF_FILLMODE_NONE, True)
    _copy_style(obj, path)
    split = pdfium.PdfObject(path, pdf=page.document)
    split.set_matrix(obj.get_matrix())
    return split


def _put(page: Page, obj: pdfium.PdfObject, index: int) -> None:
    if index < raw.FPDFPage_CountObjects(page.page.raw):
        if not raw.FPDFPage_InsertObjectAtIndex(page.page.raw, obj.raw, index):
            raise EditError("pdfium refused an object")
        obj._detach_finalizer()
        obj.page, obj.pdf = page.page, page.document
    else:
        page.page.insert_obj(obj)


def _replace(page: Page, index: int, old: pdfium.PdfObject, new: pdfium.PdfObject) -> None:
    page.page.remove_obj(old)
    _put(page, new, index)


def split_lines(page: Page) -> int:
    split = 0
    for index, obj in enumerate(page.objects()):
        twin = _split(page, obj)
        if twin is not None:
            _replace(page, index, obj, twin)
            split += 1
    return split


def shift(page: Page, dx_mm: float, dy_mm: float) -> None:
    for obj in page.objects():
        obj.transform(pdfium.PdfMatrix().translate(dx_mm * PT_PER_MM, -dy_mm * PT_PER_MM))


def recrop(page: Page, left_mm: float, top_mm: float, right_mm: float, bottom_mm: float) -> None:
    x0, y0, x1, y1 = page.page.get_mediabox()
    box = (x0 - left_mm * PT_PER_MM, y0 - bottom_mm * PT_PER_MM, x1 + right_mm * PT_PER_MM, y1 + top_mm * PT_PER_MM)
    page.page.set_mediabox(*box)
    page.page.set_cropbox(*box)

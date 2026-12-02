from __future__ import annotations

import ctypes
from dataclasses import dataclass
from typing import Any

from agent.drawings import sheet_diff
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.sheet_types import sheet_from_plain

MAX_REGIONS = 12
MAX_SUMMARY = 8
MAX_LABEL = 200
MIN_SEGMENTS = 8
SAME_PLACE_SHARE = 0.01
SMALLEST_MARK_SHARE = 0.005
DEVICE_SCALE = 1000
MARK_SUBTYPES = {
    "INK": "Markierung",
    "HIGHLIGHT": "Hervorhebung",
    "SQUARE": "Rechteck",
    "CIRCLE": "Kreis",
    "POLYGON": "Polygon",
    "POLYLINE": "Linienzug",
    "LINE": "Linie",
    "FREETEXT": "Textfeld",
    "TEXT": "Notiz",
    "STAMP": "Markierung",
}
UNCHANGED = "Linien und Beschriftungen sind in beiden Fassungen gleich."

Mark = tuple[str, tuple[float, float, float, float]]


@dataclass(frozen=True)
class GeometricChanges:
    regions: tuple[dict[str, Any], ...]
    summary: tuple[str, ...]
    matrix: list[float]
    anchors: int


def read_page(pdf: bytes, page: int) -> Sheet:
    from knowledge_layer.sheet.figures import group_figures
    from knowledge_layer.sheet.figures import overstruck_glyphs
    from knowledge_layer.sheet.reader import read_sheet

    plain = read_sheet(pdf, page)
    return sheet_from_plain(plain, group_figures(plain["characters"]), overstruck_glyphs(plain["characters"]))


def _quoted(text: str | None) -> str:
    return f"„{inert(text or '', 40)}“"


def _figure_words(change: sheet_diff.FigureChange) -> str:
    if change.kind == "changed":
        return f"{_quoted(change.before)} jetzt {_quoted(change.after)}"
    if change.kind == "added":
        return f"neu: {_quoted(change.after)}"
    return f"entfallen: {_quoted(change.before)}"


def _line_words(change: sheet_diff.Change) -> list[str]:
    gone, new = change.removed_mm >= sheet_diff.MIN_CHANGE_MM, change.added_mm >= sheet_diff.MIN_CHANGE_MM
    if gone and new:
        return ["Linien geändert"]
    if gone:
        return ["Linien entfallen"]
    return ["Linien neu"] if new else []


def label(change: sheet_diff.Change) -> str:
    parts = [_figure_words(figure) for figure in change.figures[:3]]
    if len(change.figures) > 3:
        parts.append(f"{len(change.figures) - 3} weitere Beschriftungen")
    text = ", ".join(parts + _line_words(change)) or "Änderung"
    text = text[0].upper() + text[1:]
    return text if len(text) <= MAX_LABEL else text[: MAX_LABEL - 1] + "…"


def _region(sheet: Sheet, box: Box, page: int, text: str) -> dict[str, Any]:
    x0, y0 = max(0.0, box[0] / sheet.width_pt), max(0.0, box[1] / sheet.height_pt)
    x1, y1 = min(1.0, box[2] / sheet.width_pt), min(1.0, box[3] / sheet.height_pt)
    return {
        "page": page,
        "x": round(x0, 5),
        "y": round(y0, 5),
        "w": round(x1 - x0, 5),
        "h": round(y1 - y0, 5),
        "label": text,
    }


def _summary(result: sheet_diff.SheetDiff, alignment: sheet_diff.Alignment) -> list[str]:
    total = len(result.changes) + result.more
    if total == 0:
        return [UNCHANGED]
    changed = [figure for change in result.changes for figure in change.figures if figure.kind == "changed"]
    lines = [
        f"{total} {'Stelle' if total == 1 else 'Stellen'} geändert, aus den Linien und Texten der Dateien gelesen."
    ]
    lines.extend(f"Maß oder Text {_figure_words(figure)}." for figure in changed[:4])
    if alignment.source == "figures" and alignment.shift != (0.0, 0.0):
        lines.append(f"Die Fassungen liegen verschoben, ausgerichtet über {alignment.agreeing} gleiche Beschriftungen.")
    if total > MAX_REGIONS:
        lines.append(f"{total - MAX_REGIONS} kleinere Stellen sind nicht einzeln markiert.")
    return lines


def _subtype_names() -> dict[int, str]:
    from pypdfium2 import raw

    named = ((getattr(raw, f"FPDF_ANNOT_{key}", None), words) for key, words in MARK_SUBTYPES.items())
    return {subtype: words for subtype, words in named if subtype is not None}


def _shown(raw: Any, handle: Any, x: float, y: float, size: tuple[int, int]) -> tuple[float, float]:
    dx, dy = ctypes.c_int(), ctypes.c_int()
    raw.FPDF_PageToDevice(handle, 0, 0, size[0], size[1], 0, x, y, ctypes.byref(dx), ctypes.byref(dy))
    return dx.value / size[0], dy.value / size[1]


def _mark(raw: Any, handle: Any, annot: Any, names: dict[int, str], size: tuple[int, int]) -> Mark | None:
    name = names.get(raw.FPDFAnnot_GetSubtype(annot))
    rect = raw.FS_RECTF()
    if name is None or not raw.FPDFAnnot_GetRect(annot, ctypes.byref(rect)):
        return None
    ax, ay = _shown(raw, handle, rect.left, rect.bottom, size)
    bx, by = _shown(raw, handle, rect.right, rect.top, size)
    return name, (min(ax, bx), min(ay, by), abs(bx - ax), abs(by - ay))


def page_marks(pdf: bytes, page: int) -> list[Mark]:
    import pypdfium2 as pdfium
    from pypdfium2 import raw

    document = pdfium.PdfDocument(pdf)
    try:
        handle = document[page - 1]
        width, height = handle.get_size()
        size = (round(width * DEVICE_SCALE), round(height * DEVICE_SCALE))
        annots = [raw.FPDFPage_GetAnnot(handle, index) for index in range(raw.FPDFPage_GetAnnotCount(handle))]
        names = _subtype_names()
        marks = [_mark(raw, handle, annot, names, size) for annot in annots]
        for annot in annots:
            raw.FPDFPage_CloseAnnot(annot)
        return [mark for mark in marks if mark is not None]
    finally:
        document.close()


def _was_there(mark: Mark, before: list[tuple[str, tuple[float, float]]]) -> bool:
    name, (x, y, _, _) = mark
    return any(
        kind == name and abs(px - x) < SAME_PLACE_SHARE and abs(py - y) < SAME_PLACE_SHARE for kind, (px, py) in before
    )


def new_marks(older_pdf: bytes, newer_pdf: bytes, page: int, matrix: list[float]) -> list[dict[str, Any]]:
    a, b, c, d, e, f = matrix
    before = [(name, (a * x + c * y + e, b * x + d * y + f)) for name, (x, y, _, _) in page_marks(older_pdf, page)]
    added = [mark for mark in page_marks(newer_pdf, page) if not _was_there(mark, before)]
    return [
        {
            "page": page,
            "x": round(x, 5),
            "y": round(y, 5),
            "w": round(max(w, SMALLEST_MARK_SHARE), 5),
            "h": round(max(h, SMALLEST_MARK_SHARE), 5),
            "label": f"{name} neu, nur im PDF darübergelegt, keine Planänderung",
        }
        for name, (x, y, w, h) in added
    ]


def _with_marks(summary: list[str], drawn: bool, marks: int) -> list[str]:
    if not marks:
        return summary
    words = f"Neu {'ist eine Markierung' if marks == 1 else f'sind {marks} Markierungen'}, im PDF darübergelegt."
    return [*(summary if drawn else [UNCHANGED]), words]


def compare_pages(older_pdf: bytes, newer_pdf: bytes, page: int) -> GeometricChanges | None:
    older, newer = read_page(older_pdf, page), read_page(newer_pdf, page)
    if older.scan or newer.scan or min(len(older.segments), len(newer.segments)) < MIN_SEGMENTS:
        return None
    alignment = sheet_diff.align(older, newer)
    if isinstance(alignment, sheet_diff.NotAligned):
        return None
    result = sheet_diff.compare(older, newer, alignment)
    if isinstance(result, sheet_diff.TooDifferent):
        return None
    matrix = sheet_diff.share_matrix(alignment, older, newer)
    marks = new_marks(older_pdf, newer_pdf, page, matrix)
    drawn = [_region(newer, change.box, page, label(change)) for change in result.changes]
    summary = _with_marks(_summary(result, alignment), bool(drawn), len(marks))
    return GeometricChanges(
        regions=tuple((marks + drawn)[:MAX_REGIONS]),
        summary=tuple(summary[:MAX_SUMMARY]),
        matrix=matrix,
        anchors=alignment.agreeing,
    )

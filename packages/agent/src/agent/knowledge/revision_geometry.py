from __future__ import annotations

import ctypes
from dataclasses import dataclass
from typing import Any

from agent.common.pdfium import open_pdf
from agent.common.pdfium import pdfium_raw
from agent.drawings import sheet_diff
from agent.drawings import sheet_openings
from agent.drawings import sheet_scale
from agent.drawings.sheet_parts import Part
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.sheet_types import sheet_from_plain
from agent.knowledge import revision_head

MAX_REGIONS = 12
MAX_SUMMARY = 8
MAX_OPENING_LINES = 3
MAX_TAGS_LISTED = 8
MAX_LABEL = 200
MIN_SEGMENTS = 8
SHIFT_NOTICED_PT = 1.0
SAME_PLACE_SHARE = 0.01
SMALLEST_MARK_SHARE = 0.005
DEVICE_SCALE = 1000
MARK_SUBTYPES = ("INK", "HIGHLIGHT", "SQUARE", "CIRCLE", "POLYGON", "POLYLINE", "LINE", "FREETEXT", "TEXT", "STAMP")
UNCHANGED = "Linework and printed text are the same in both revisions."

Mark = tuple[str, tuple[float, float, float, float]]
Share = tuple[float, float, float, float]


@dataclass(frozen=True)
class Moved:
    before: Share
    after: Share
    shift_mm: tuple[float, float]
    shift_m: tuple[float, float] | None = None
    scale: int | None = None


@dataclass(frozen=True)
class GeometricChanges:
    regions: tuple[dict[str, Any], ...]
    summary: tuple[str, ...]
    matrix: list[float]
    anchors: int
    facts: dict[str, Any]
    openings: tuple[dict[str, Any], ...] = ()
    moves: tuple[Moved, ...] = ()

    @property
    def shown(self) -> tuple[dict[str, Any], ...]:
        return self.regions[:MAX_REGIONS]


def read_page(pdf: bytes, page: int) -> Sheet:
    from knowledge_layer.sheet.figures import group_figures
    from knowledge_layer.sheet.figures import overstruck_glyphs
    from knowledge_layer.sheet.reader import read_sheet

    plain = read_sheet(pdf, page)
    return sheet_from_plain(plain, group_figures(plain["characters"]), overstruck_glyphs(plain["characters"]))


def _quoted(text: str | None) -> str:
    return f'"{inert(text or "", 40)}"'


def _figure_words(change: sheet_diff.FigureChange) -> str:
    if change.kind == "changed":
        return f"{_quoted(change.before)} now {_quoted(change.after)}"
    if change.kind == "added":
        return f"new: {_quoted(change.after)}"
    return f"gone: {_quoted(change.before)}"


def lines_of(change: sheet_diff.Change | Part) -> str | None:
    gone, new = change.removed_mm >= sheet_diff.MIN_CHANGE_MM, change.added_mm >= sheet_diff.MIN_CHANGE_MM
    if gone and new:
        return "changed"
    if gone:
        return "removed"
    return "added" if new else None


def label(change: sheet_diff.Change) -> str:
    parts = [_figure_words(figure) for figure in change.figures[:3]]
    if len(change.figures) > 3:
        parts.append(f"{len(change.figures) - 3} more labels")
    lines = lines_of(change)
    text = ", ".join(parts + ([f"lines {lines}"] if lines else [])) or "change"
    text = text[0].upper() + text[1:]
    return text if len(text) <= MAX_LABEL else text[: MAX_LABEL - 1] + "…"


def described(change: sheet_diff.Change, *, title_block: bool = False) -> dict[str, Any]:
    figures = [
        {
            "kind": figure.kind,
            "before": inert(figure.before or "", 40) or None,
            "after": inert(figure.after or "", 40) or None,
        }
        for figure in change.figures[:3]
    ]
    return {
        "figures": figures,
        "more_figures": max(0, len(change.figures) - 3),
        "lines": lines_of(change),
        "markup": None,
        "title_block": title_block,
    }


def share_box(sheet: Sheet, box: Box) -> dict[str, float]:
    x0, y0 = max(0.0, box[0] / sheet.width_pt), max(0.0, box[1] / sheet.height_pt)
    x1, y1 = min(1.0, box[2] / sheet.width_pt), min(1.0, box[3] / sheet.height_pt)
    return {"x": round(x0, 5), "y": round(y0, 5), "w": round(max(0.0, x1 - x0), 5), "h": round(max(0.0, y1 - y0), 5)}


def _region(sheet: Sheet, box: Box, page: int, text: str) -> dict[str, Any]:
    return {"page": page, **share_box(sheet, box), "label": text}


def _share(sheet: Sheet, box: Box) -> Share:
    return box[0] / sheet.width_pt, box[1] / sheet.height_pt, box[2] / sheet.width_pt, box[3] / sheet.height_pt


def moved(sheet: Sheet, move: sheet_diff.Move) -> Moved:
    after = move.box_after
    reading = sheet_scale.scale_at(sheet, ((after[0] + after[2]) / 2, (after[1] + after[3]) / 2))
    found = _share(sheet, move.box_before), _share(sheet, after), move.shift_mm
    if reading.state == "uncalibrated" or reading.metres_per_point is None or reading.ratio is None:
        return Moved(*found)
    metres = tuple(round(value * reading.metres_per_point, 3) for value in move.shift)
    return Moved(*found, shift_m=(metres[0], metres[1]), scale=round(reading.ratio))


def _box(share: Share) -> dict[str, float]:
    return {"x": share[0], "y": share[1], "w": share[2] - share[0], "h": share[3] - share[1]}


def move_row(page: int, move: Moved) -> dict[str, Any]:
    metres = None if move.shift_m is None else {"x": move.shift_m[0], "y": move.shift_m[1]}
    return {
        "page": page,
        "before": _box(move.before),
        "after": _box(move.after),
        "shift_mm": {"x": move.shift_mm[0], "y": move.shift_mm[1]},
        "shift_m": metres,
        "scale": move.scale,
    }


def _shifted(alignment: sheet_diff.Alignment) -> bool:
    return alignment.source == "figures" and max(abs(alignment.shift[0]), abs(alignment.shift[1])) > SHIFT_NOTICED_PT


def _total(places: revision_head.Places) -> int:
    return len(places.drawing) + (places.head is not None)


def _summary(places: revision_head.Places, alignment: sheet_diff.Alignment) -> list[str]:
    total = _total(places)
    if total == 0:
        return [UNCHANGED]
    changed = [figure for change in places.drawing for figure in change.figures if figure.kind == "changed"]
    lines = [f"{total} place{'' if total == 1 else 's'} changed, read from the files' linework and text."]
    lines.extend(f"Dimension or text {_figure_words(figure)}." for figure in changed[:4])
    if places.head is not None:
        lines.append(f"{revision_head.words(places.head)}.")
    if _shifted(alignment):
        lines.append(f"The revisions are shifted; aligned by {alignment.agreeing} labels printed on both.")
    if total > MAX_REGIONS:
        lines.append(f"{total - MAX_REGIONS} smaller places are not marked one by one.")
    return lines


def _tags(matches: list[sheet_openings.OpeningMatch]) -> str:
    listed = ", ".join(_quoted(match.tag) for match in matches[:MAX_TAGS_LISTED])
    more = len(matches) - MAX_TAGS_LISTED
    return listed + (f" and {more} more" if more > 0 else "")


def _opening_words(match: sheet_openings.OpeningMatch) -> str:
    size = f" ({inert(match.size, 20)})" if match.size else ""
    other = "newer" if match.side == "older" else "older"
    return (
        f"Opening {_quoted(match.tag)}{size} of the {match.side} plan has no opening at its place in the {other} "
        "plan: the wall is drawn through."
    )


def opening_summary(matches: list[sheet_openings.OpeningMatch]) -> list[str]:
    walled = [match for match in matches if match.counterpart == "wall"]
    open_ = [match for match in matches if match.counterpart == "opening"]
    lines = [_opening_words(match) for match in walled[:MAX_OPENING_LINES]]
    if len(walled) > MAX_OPENING_LINES:
        lines.append(f"Also without an opening at their place: {_tags(walled[MAX_OPENING_LINES:])}.")
    if open_:
        lines.append(f"Tagged openings with an opening at their place in the other plan: {_tags(open_)}.")
    return lines


def _opening_row(newer: Sheet, page: int, match: sheet_openings.OpeningMatch) -> dict[str, Any]:
    placed = {key: value for key, value in _region(newer, match.box, page, match.tag).items() if key != "label"}
    return {
        **placed,
        "tag": match.tag,
        "size": match.size,
        "side": match.side,
        "counterpart": match.counterpart,
    }


def _apart(region: dict[str, Any], opening: dict[str, Any]) -> float:
    dx = max(region["x"] - opening["x"] - opening["w"], 0.0, opening["x"] - region["x"] - region["w"])
    dy = max(region["y"] - opening["y"] - opening["h"], 0.0, opening["y"] - region["y"] - region["h"])
    return max(dx, dy)


def _named(regions: list[dict[str, Any]], openings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Say at the drawn place nearest to it that a tagged opening has no opening in the other plan."""
    said: dict[int, list[str]] = {}
    candidates = [index for index, region in enumerate(regions) if not region["change"]["title_block"]]
    for opening in (row for row in openings if row["counterpart"] == "wall"):
        nearest = min(candidates, key=lambda index: _apart(regions[index], opening), default=None)
        if nearest is not None and _apart(regions[nearest], opening) <= SAME_PLACE_SHARE:
            said.setdefault(nearest, []).append(
                f"Opening {_quoted(opening['tag'])} has no opening here in the other plan"
            )
    named = []
    for index, region in enumerate(regions):
        if index not in said:
            named.append(region)
            continue
        text = f"{'; '.join(said[index])}; {region['label'][0].lower()}{region['label'][1:]}"
        named.append({**region, "label": text if len(text) <= MAX_LABEL else text[: MAX_LABEL - 1] + "…"})
    return named


def _subtype_names() -> dict[int, str]:
    raw = pdfium_raw()
    named = ((getattr(raw, f"FPDF_ANNOT_{key}", None), key.lower()) for key in MARK_SUBTYPES)
    return {subtype: name for subtype, name in named if subtype is not None}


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
    raw = pdfium_raw()
    with open_pdf(pdf) as document:
        handle = document[page - 1]
        width, height = handle.get_size()
        size = (round(width * DEVICE_SCALE), round(height * DEVICE_SCALE))
        annots = [raw.FPDFPage_GetAnnot(handle, index) for index in range(raw.FPDFPage_GetAnnotCount(handle))]
        names = _subtype_names()
        marks = [_mark(raw, handle, annot, names, size) for annot in annots]
        for annot in annots:
            raw.FPDFPage_CloseAnnot(annot)
        return [mark for mark in marks if mark is not None]


def was_there(mark: Mark, before: list[tuple[str, tuple[float, float]]]) -> bool:
    name, (x, y, _, _) = mark
    return any(
        kind == name and abs(px - x) < SAME_PLACE_SHARE and abs(py - y) < SAME_PLACE_SHARE for kind, (px, py) in before
    )


def _mark_box(mark: Mark) -> dict[str, float]:
    _, (x, y, w, h) = mark
    return {
        "x": round(x, 5),
        "y": round(y, 5),
        "w": round(max(w, SMALLEST_MARK_SHARE), 5),
        "h": round(max(h, SMALLEST_MARK_SHARE), 5),
    }


def added_marks(
    older_pdf: bytes, newer_pdf: bytes, pages: tuple[int, int], matrix: list[float]
) -> list[tuple[str, dict[str, float]]]:
    a, b, c, d, e, f = matrix
    older = page_marks(older_pdf, pages[0])
    before = [(name, (a * x + c * y + e, b * x + d * y + f)) for name, (x, y, _, _) in older]
    return [(mark[0], _mark_box(mark)) for mark in page_marks(newer_pdf, pages[1]) if not was_there(mark, before)]


def new_marks(older_pdf: bytes, newer_pdf: bytes, page: int, matrix: list[float]) -> list[dict[str, Any]]:
    return [
        {
            "page": page,
            **box,
            "label": "Markup drawn over the PDF, not a change to the drawing",
            "change": {"figures": [], "more_figures": 0, "lines": None, "markup": name},
        }
        for name, box in added_marks(older_pdf, newer_pdf, (page, page), matrix)
    ]


def _with_marks(summary: list[str], drawn: bool, marks: int) -> list[str]:
    if not marks:
        return summary
    words = f"{marks} new markup{'' if marks == 1 else 's'} drawn over the PDF."
    return [*(summary if drawn else [UNCHANGED]), words]


def _overlay(matches: list[sheet_openings.OpeningMatch]) -> bool:
    return any(match.side == "older" for match in matches) and not any(match.side == "newer" for match in matches)


def _label_only_ours(change: sheet_diff.Change) -> bool:
    return (
        bool(change.figures)
        and all(figure.kind == "added" for figure in change.figures)
        and max(change.removed_mm, change.added_mm) < sheet_diff.MIN_CHANGE_MM
    )


def _without_our_labels(
    places: revision_head.Places, matches: list[sheet_openings.OpeningMatch]
) -> tuple[revision_head.Places, int]:
    if not _overlay(matches):
        return places, 0
    kept = tuple(change for change in places.drawing if not _label_only_ours(change))
    return revision_head.Places(kept, places.head), len(places.drawing) - len(kept)


def _left_out(count: int) -> list[str]:
    if not count:
        return []
    return [
        f"Left out: {count} place{'' if count == 1 else 's'} where only the newer plan prints a label, "
        "such as a room area; the older plan is another discipline's."
    ]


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
    matches = sheet_openings.reconcile(older, newer, alignment)
    places, ours_only = _without_our_labels(revision_head.split(result.changes), matches)
    drawn = [
        {**_region(newer, change.box, page, label(change)), "change": described(change)} for change in places.drawing
    ]
    if places.head is not None:
        head = _region(newer, places.head.box, page, revision_head.words(places.head))
        drawn.append({**head, "change": described(places.head, title_block=True)})
    openings = [_opening_row(newer, page, match) for match in matches]
    drawn = _named(drawn, openings)
    total = _total(places)
    summary = _with_marks(_summary(places, alignment), bool(drawn), len(marks))
    summary = summary[:1] + opening_summary(matches) + _left_out(ours_only) + summary[1:]
    return GeometricChanges(
        regions=tuple(marks + drawn),
        summary=tuple(summary[:MAX_SUMMARY]),
        matrix=matrix,
        anchors=alignment.agreeing,
        facts={
            "places": total,
            "unmarked": max(0, total - MAX_REGIONS),
            "shifted": _shifted(alignment),
            "anchors": alignment.agreeing,
            "markups": len(marks),
        },
        openings=tuple(openings),
        moves=tuple(moved(newer, move) for move in result.moves),
    )

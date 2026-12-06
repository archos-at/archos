"""A new revision's differences as review items: the places the diff finds on a page that no open mark asked for,
and what the revision did at each mark that asked. Geometry only: no model call, so nothing here is a guess."""

from __future__ import annotations

import logging
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from agent.drawings import sheet_diff
from agent.drawings import sheet_figures
from agent.drawings import sheet_scale
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.knowledge import revision_geometry
from agent.knowledge import revision_head
from agent.knowledge import revision_recheck
from agent.knowledge.revision_crops import Share
from agent.knowledge.revision_crops import bounds
from agent.knowledge.revision_crops import mapped

logger = logging.getLogger(__name__)

MAX_PAGES = 12
MAX_AREA = 60
AREA_REACH_SHARE = 0.25
MIN_AXIS_LABELS = 2
DETECTS_FROM_MM = sheet_diff.TOLERANCE_CELLS * sheet_diff.CELL_MM
NOT_COMPARED = ("line_weight", "colour", "images")
_PT_PER_MM = 72 / 25.4

Reason = Literal[
    "not_a_drawing",
    "page_missing",
    "scanned",
    "few_lines",
    "axes_unread",
    "page_size",
    "few_shared",
    "too_different",
    "points_apart",
    "unreadable",
]
Side = Literal["older", "newer"]
Answer = Literal["changed_here", "no_change_here", "drawn_elsewhere", "not_found"]
Guard = Literal["level", "dimension", "fire_rating"]

AXIS_LABEL = re.compile(r"^(?:\d{1,2}|[A-Z])$")
FIRE_RATING = re.compile(r"\b(?:R?EI[MW]?\d?\s?-?\s?\d{2,3}|EW\s?\d{2,3}|[TF]\s?\d{2,3})\b", re.IGNORECASE)
AREA_NAME = re.compile(
    r"^(?:(?:unit|apartment|apt\.?|flat|top|whg\.?|wohnung|w)\s?\d{1,3}[a-z]?"
    r"|corridor|stair|stairs|staircase|stairwell|lobby|core|landing|foyer|flur|gang|stiege|stiegenhaus|treppenhaus)$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Picked:
    older: tuple[Point, Point]
    newer: tuple[Point, Point]


def failure(reason: Reason, side: Side | None = None, count: int | None = None) -> dict[str, Any]:
    return {"reason": reason, "side": side, "count": count}


def failed(page: int, reasons: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "page": page,
        "state": "failed",
        "reasons": reasons,
        "alignment": None,
        "differences": 0,
        "more": 0,
        "changes": [],
        "answers": [],
    }


def axis_labels(texts: Sequence[str]) -> list[str]:
    labels = {" ".join(text.split()) for text in texts}
    found = [label for label in labels if AXIS_LABEL.match(label)]
    return sorted(found, key=lambda label: (not label.isdigit(), int(label) if label.isdigit() else 0, label))


def printed_grid(sheet: Sheet) -> int:
    seen: dict[str, int] = {}
    for figure in sheet.figures:
        key = " ".join(figure.text.split())
        if AXIS_LABEL.match(key):
            seen[key] = seen.get(key, 0) + 1
    return sum(1 for count in seen.values() if count == 1)


def same_size(older: Sheet, newer: Sheet) -> bool:
    share = sheet_diff.SAME_PAGE_SHARE
    return (
        abs(older.width_pt - newer.width_pt) <= share * newer.width_pt
        and abs(older.height_pt - newer.height_pt) <= share * newer.height_pt
    )


def why_not_aligned(older: Sheet, newer: Sheet, found: sheet_diff.NotAligned) -> list[dict[str, Any]]:
    reasons = []
    grids = {"older": printed_grid(older), "newer": printed_grid(newer)}
    for side, other in (("older", "newer"), ("newer", "older")):
        if grids[side] < MIN_AXIS_LABELS <= grids[other]:
            reasons.append(failure("axes_unread", side))  # type: ignore[arg-type]
    if not same_size(older, newer):
        reasons.append(failure("page_size"))
    if not reasons:
        reasons.append(failure("few_shared", count=found.anchors))
    return reasons


def guard_of(change: sheet_diff.Change) -> Guard | None:
    texts = [text for figure in change.figures for text in (figure.before, figure.after) if text]
    if any(FIRE_RATING.search(text) for text in texts):
        return "fire_rating"
    kinds = {sheet_figures.text_kind(text) for text in texts}
    if "level_mark" in kinds:
        return "level"
    if kinds & {"dimension", "opening_size"}:
        return "dimension"
    return None


def area_of(sheet: Sheet, box: Box) -> str | None:
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    reach = AREA_REACH_SHARE * math.hypot(sheet.width_pt, sheet.height_pt)
    named = [
        (math.hypot(figure.centre[0] - cx, figure.centre[1] - cy), " ".join(figure.text.split()))
        for figure in sheet.figures
        if AREA_NAME.match(" ".join(figure.text.split()))
    ]
    near = [entry for entry in named if entry[0] <= reach]
    if not near:
        return None
    return inert(min(near)[1], MAX_AREA) or None


def _meets(a: Share, b: Share) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def _placed(page: int, box: Share) -> dict[str, Any]:
    x0, y0, x1, y1 = box
    return {"page": page, **{key: round(value, 5) for key, value in zip("xywh", (x0, y0, x1 - x0, y1 - y0))}}


def answered(
    page: int,
    marks: Sequence[revision_recheck.Mark],
    matrix: list[float],
    places: Sequence[Share],
    moves: Sequence[revision_geometry.Moved],
) -> tuple[list[dict[str, Any]], set[int]]:
    answers, taken = [], set()
    for found in marks:
        where = revision_recheck.on_sheet(mapped(matrix, found.box))
        if where is None:
            answers.append({"id": found.id, "state": "not_found", "placed": None})
            continue
        move = revision_recheck.moved_from(where, moves)
        now = None if move is None else revision_recheck.on_sheet(revision_recheck._shifted(where, move))
        near = {index for index, place in enumerate(places) if _meets(where, place) or (now and _meets(now, place))}
        taken |= near
        if now is not None:
            answers.append({"id": found.id, "state": "drawn_elsewhere", "placed": _placed(page, now)})
        else:
            state: Answer = "changed_here" if near else "no_change_here"
            answers.append({"id": found.id, "state": state, "placed": _placed(page, where)})
    return answers, taken


def _move_at(box: Share, moves: Sequence[revision_geometry.Moved]) -> revision_geometry.Moved | None:
    return next((move for move in moves if _meets(box, move.after) or _meets(box, move.before)), None)


def _item(
    older: Sheet, newer: Sheet, page: int, change: sheet_diff.Change, moves: Sequence[revision_geometry.Moved]
) -> dict[str, Any]:
    region = revision_geometry._region(newer, change.box, page, revision_geometry.label(change))
    move = _move_at(bounds(region), moves)
    x, y, w, h = older.share_box(change.box_before)
    return {
        **region,
        "before_box": {"x": x, "y": y, "w": w, "h": h},
        "change": revision_geometry.described(change),
        "area": area_of(newer, change.box),
        "guard": guard_of(change),
        "move": None if move is None else revision_geometry.move_row(page, move),
    }


def _scale(sheet: Sheet) -> int | None:
    reading = sheet_scale.scale_at(sheet, (sheet.width_pt / 2, sheet.height_pt / 2))
    return None if reading.state == "uncalibrated" or reading.ratio is None else round(reading.ratio)


def aligned_by(alignment: sheet_diff.Alignment) -> str:
    return {"figures": "texts", "same_page": "same_page", "points": "points"}[alignment.source]


def page_items(
    older: Sheet, newer: Sheet, page: int, marks: Sequence[revision_recheck.Mark], picked: Picked | None = None
) -> dict[str, Any]:
    reasons = [
        failure("scanned" if sheet.scan else "few_lines", side)  # type: ignore[arg-type]
        for side, sheet in (("older", older), ("newer", newer))
        if sheet.scan or len(sheet.segments) < revision_geometry.MIN_SEGMENTS
    ]
    if reasons:
        return failed(page, reasons)
    alignment = (
        sheet_diff.align_by_points(older, newer, picked.older, picked.newer)
        if picked
        else sheet_diff.align(older, newer)
    )
    if isinstance(alignment, sheet_diff.NotAligned):
        return failed(page, [failure("points_apart")] if picked else why_not_aligned(older, newer, alignment))
    result = sheet_diff.compare(older, newer, alignment)
    if isinstance(result, sheet_diff.TooDifferent):
        return failed(page, [failure("too_different", count=round(result.changed_share * 100))])
    matrix = sheet_diff.share_matrix(alignment, older, newer)
    places = revision_head.split(result.changes)
    moves = [revision_geometry.moved(newer, move) for move in result.moves]
    items = [_item(older, newer, page, change, moves) for change in places.drawing]
    answers, taken = answered(
        page, [mark for mark in marks if mark.page == page], matrix, [bounds(item) for item in items], moves
    )
    return {
        "page": page,
        "state": "aligned",
        "reasons": [],
        "alignment": {
            "by": aligned_by(alignment),
            "matrix": matrix,
            "anchors": alignment.agreeing,
            "grid": axis_labels(alignment.agreeing_texts),
            "max_deviation_mm": round(alignment.residual_pt / _PT_PER_MM, 1),
            "detects_from_mm": DETECTS_FROM_MM,
            "scale": _scale(newer),
            "title_block_excluded": places.head is not None,
            "not_compared": list(NOT_COMPARED),
        },
        "differences": len(places.drawing) + (places.head is not None) + result.more,
        "more": result.more,
        "changes": [item for index, item in enumerate(items) if index not in taken],
        "answers": answers,
    }


def revision_items(
    older_pdf: bytes, newer_pdf: bytes, marks: Sequence[revision_recheck.Mark], picked: dict[int, Picked] | None = None
) -> list[dict[str, Any]]:
    """Every page both revisions have, up to MAX_PAGES: aligned or why not, its unasked places, its answered marks."""
    picked = picked or {}
    try:
        last = min(revision_recheck.page_counts(older_pdf, newer_pdf))
    except Exception:  # noqa: BLE001 - a file pdfium cannot open is no drawing to compare
        return [failed(1, [failure("not_a_drawing")])]
    return [_page(older_pdf, newer_pdf, page, marks, picked.get(page)) for page in range(1, min(last, MAX_PAGES) + 1)]


def _page(
    older_pdf: bytes, newer_pdf: bytes, page: int, marks: Sequence[revision_recheck.Mark], picked: Picked | None
) -> dict[str, Any]:
    try:
        older = revision_geometry.read_page(older_pdf, page)
        newer = revision_geometry.read_page(newer_pdf, page)
        return page_items(older, newer, page, marks, picked)
    except Exception:  # noqa: BLE001 - one page that cannot be read leaves the other pages compared
        logger.warning("Page %d of a revision pair could not be compared", page, exc_info=True)
        return failed(page, [failure("unreadable")])

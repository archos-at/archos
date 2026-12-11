"""What the one engine (revision_changes) reads beside the diff: why a page pair did not align, the room a place lies
in, and what the newer Fassung did at each open mark. Geometry only: no model call, so nothing here is a guess."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from agent.drawings import sheet_diff
from agent.drawings.sheet_figures import is_area
from agent.drawings.sheet_figures import room_stamps
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.knowledge import revision_geometry
from agent.knowledge import revision_recheck
from agent.knowledge.revision_crops import Share
from agent.knowledge.revision_crops import mapped

MAX_AREA = 60
AREA_REACH_SHARE = 0.25
MIN_AXIS_LABELS = 2
DETECTS_FROM_MM = sheet_diff.TOLERANCE_CELLS * sheet_diff.CELL_MM
NOT_COMPARED = ("line_weight", "colour", "images")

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
ROOM_NUMBER = re.compile(r"^[A-Z]{0,2}\d+(?:[.\-/]\d+)*[a-z]?\s+(?=\S)")
MEASURE_LINE = re.compile(
    r"^(?:FBOK|BRH|RDOK|FFB|RFB|RH|LH|DH|FB|OK|UK|H|U)(?:\s*[:=]|\b.*\d)"
    r"|\d\s*(?:m²|m2|qm|cm|mm|m)(?![A-Za-zÄÖÜäöüß0-9])"
    r"|\d,\d"
)


@dataclass(frozen=True)
class Picked:
    older: tuple[Point, Point]
    newer: tuple[Point, Point]


def failure(reason: Reason, side: Side | None = None, count: int | None = None) -> dict[str, Any]:
    return {"reason": reason, "side": side, "count": count}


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


def aligned_by(alignment: sheet_diff.Alignment) -> str:
    return {"figures": "texts", "same_page": "same_page", "points": "points"}[alignment.source]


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


def _stamp_name(sheet: Sheet, block: Sequence[int]) -> tuple[Point, str] | None:
    for index in block:
        figure = sheet.figures[index]
        name = ROOM_NUMBER.sub("", " ".join(figure.text.split()))
        if is_area(figure) or MEASURE_LINE.search(name) or not any(char.isalpha() for char in name):
            continue
        return figure.centre, name
    return None


def area_names(sheet: Sheet) -> list[tuple[Point, str]]:
    """Every name a change can be placed by: a room stamp's name, a unit's, a corridor's or a stair's."""
    kept = sheet.memo.get("area_names")
    if kept is None:
        stamps = [named for block in room_stamps(sheet.figures) if (named := _stamp_name(sheet, block)) is not None]
        spaces = [
            (figure.centre, " ".join(figure.text.split()))
            for figure in sheet.figures
            if AREA_NAME.match(" ".join(figure.text.split()))
        ]
        kept = sheet.memo["area_names"] = stamps + spaces
    return kept


def area_of(sheet: Sheet, box: Box) -> str | None:
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    reach = AREA_REACH_SHARE * math.hypot(sheet.width_pt, sheet.height_pt)
    near = [(distance, name) for (x, y), name in area_names(sheet) if (distance := math.hypot(x - cx, y - cy)) <= reach]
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

from __future__ import annotations

import math
import re
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from agent.drawings import sheet_probe
from agent.drawings.sheet_diff import Alignment
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

TAG_REACH_MM = 12.0
SAME_BOX_PT = 0.5
MIN_SIDE_PT = 1.0
MAX_SIDE_MM = 40.0
PARALLEL_DEGREES = 3.0
WALLED_SHARE = 0.9
MIN_FACES_APART_SHARE = 0.5
RIGHT_ANGLE_DEGREES = 1.0
MAX_CROSSED_BOXES = 200

TAG = re.compile(r"^[A-Za-z]{1,4}[ .\-]?\d{1,4}[A-Za-z]?$")
SIZE = re.compile(r"^\d{2,3}\s?/\s?\d{2,3}$")

Counterpart = Literal["opening", "wall"]
Side = Literal["older", "newer"]


@dataclass(frozen=True)
class TaggedOpening:
    tag: str
    size: str | None
    box: Box


@dataclass(frozen=True)
class OpeningMatch:
    tag: str
    size: str | None
    side: Side
    box: Box
    counterpart: Counterpart


def _pt_per_mm(sheet: Sheet) -> float:
    return sheet.width_pt / sheet.width_mm if sheet.width_mm else 72 / 25.4


def _diagonals(sheet: Sheet) -> list[tuple[Box, bool]]:
    table, found = sheet.segments, []
    for index in range(len(table)):
        x0, y0, x1, y1 = table.ends(index)
        if abs(x1 - x0) < MIN_SIDE_PT or abs(y1 - y0) < MIN_SIDE_PT:
            continue
        rising = (x1 - x0) * (y1 - y0) > 0
        found.append(((min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)), rising))
    return found


def _same(a: Box, b: Box) -> bool:
    return all(abs(p - q) <= SAME_BOX_PT for p, q in zip(a, b, strict=True))


def crossed_boxes(sheet: Sheet) -> list[Box]:
    """Rectangles drawn with both diagonals: the usual symbol of a wall opening on a consultant's opening plan."""
    largest = MAX_SIDE_MM * _pt_per_mm(sheet)
    diagonals = [(box, rising) for box, rising in _diagonals(sheet) if max(box[2] - box[0], box[3] - box[1]) <= largest]
    boxes: list[Box] = []
    for position, (box, rising) in enumerate(diagonals):
        if not rising:
            continue
        crossed = any(
            not other and _same(box, partner) for partner, other in diagonals[:position] + diagonals[position + 1 :]
        )
        if crossed and not any(_same(box, kept) for kept in boxes):
            boxes.append(box)
        if len(boxes) >= MAX_CROSSED_BOXES:
            break
    return boxes


def _distance(point: Point, box: Box) -> float:
    dx = max(box[0] - point[0], 0.0, point[0] - box[2])
    dy = max(box[1] - point[1], 0.0, point[1] - box[3])
    return math.hypot(dx, dy)


def _nearest(
    figures: list[Figure], box: Box, reach: float, claimed: set[int], fits: Callable[[str], bool]
) -> int | None:
    candidates = [
        (_distance(figure.centre, box), index)
        for index, figure in enumerate(figures)
        if index not in claimed and fits(figure.text.strip())
    ]
    held = [pair for pair in candidates if pair[0] <= reach]
    return min(held)[1] if held else None


def tagged_openings(sheet: Sheet) -> list[TaggedOpening]:
    reach = TAG_REACH_MM * _pt_per_mm(sheet)
    figures = list(sheet.figures)
    boxes = crossed_boxes(sheet)
    ranked = sorted(
        (
            (_distance(figure.centre, box), box_index, figure_index)
            for box_index, box in enumerate(boxes)
            for figure_index, figure in enumerate(figures)
            if TAG.match(figure.text.strip())
        ),
    )
    tag_of: dict[int, int] = {}
    claimed: set[int] = set()
    for distance, box_index, figure_index in ranked:
        if distance > reach or box_index in tag_of or figure_index in claimed:
            continue
        tag_of[box_index] = figure_index
        claimed.add(figure_index)
    found = []
    for box_index in sorted(tag_of):
        box = boxes[box_index]
        size = _nearest(figures, box, reach, claimed, lambda text: bool(SIZE.match(text)))
        if size is not None:
            claimed.add(size)
        found.append(
            TaggedOpening(
                tag=inert(figures[tag_of[box_index]].text, 40),
                size=None if size is None else inert(figures[size].text, 40),
                box=box,
            )
        )
    return found


def _faces_through(sheet: Sheet, box: Box) -> list[tuple[float, float, float]]:
    along_x = box[2] - box[0] >= box[3] - box[1]
    low, high = (box[0], box[2]) if along_x else (box[1], box[3])
    side_low, side_high = (box[1], box[3]) if along_x else (box[0], box[2])
    thickness = side_high - side_low
    band = (side_low - thickness / 2, side_high + thickness / 2)
    near = sheet_probe.index_of(sheet).near_box(
        box[0] - thickness, box[1] - thickness, box[2] + thickness, box[3] + thickness
    )
    pieces = []
    for index in near:
        x0, y0, x1, y1 = sheet.segments.ends(index)
        a0, a1, s0, s1 = (x0, x1, y0, y1) if along_x else (y0, y1, x0, x1)
        length = math.hypot(x1 - x0, y1 - y0)
        if length <= 0 or abs(s1 - s0) > length * math.sin(math.radians(PARALLEL_DEGREES)):
            continue
        lateral = (s0 + s1) / 2
        start, stop = max(min(a0, a1), low), min(max(a0, a1), high)
        if band[0] <= lateral <= band[1] and stop > start:
            pieces.append((lateral, start, stop))
    return pieces


def _covered(pieces: list[tuple[float, float]]) -> float:
    total, reached = 0.0, -math.inf
    for start, stop in sorted(pieces):
        if stop > reached:
            total += stop - max(start, reached)
            reached = stop
    return total


def walled_through(sheet: Sheet, box: Box) -> bool:
    """True when two wall faces, a wall's thickness apart, run uninterrupted across the box: no opening there."""
    along_x = box[2] - box[0] >= box[3] - box[1]
    length = (box[2] - box[0]) if along_x else (box[3] - box[1])
    thickness = (box[3] - box[1]) if along_x else (box[2] - box[0])
    lines: dict[float, list[tuple[float, float]]] = {}
    for lateral, start, stop in _faces_through(sheet, box):
        key = next((known for known in lines if abs(known - lateral) <= SAME_BOX_PT), lateral)
        lines.setdefault(key, []).append((start, stop))
    faces = sorted(lateral for lateral, pieces in lines.items() if _covered(pieces) >= WALLED_SHARE * length)
    return len(faces) >= 2 and faces[-1] - faces[0] >= MIN_FACES_APART_SHARE * thickness


def _square(alignment: Alignment) -> bool:
    turned = alignment.rotation_deg % 90
    return min(turned, 90 - turned) <= RIGHT_ANGLE_DEGREES


def _mapped(box: Box, move: Callable[[Point], Point]) -> Box:
    corners = [move(point) for point in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3]))]
    xs, ys = [point[0] for point in corners], [point[1] for point in corners]
    return min(xs), min(ys), max(xs), max(ys)


def _same_opening(opening: TaggedOpening, match: OpeningMatch) -> bool:
    x, y = (opening.box[0] + opening.box[2]) / 2, (opening.box[1] + opening.box[3]) / 2
    box = match.box
    return opening.tag == match.tag and box[0] <= x <= box[2] and box[1] <= y <= box[3]


def _matches(
    own: Sheet, other: Sheet, side: Side, move: Callable[[Point], Point], listed: Sequence[OpeningMatch] = ()
) -> list[OpeningMatch]:
    found = []
    for opening in tagged_openings(own):
        if any(_same_opening(opening, match) for match in listed) or walled_through(own, opening.box):
            continue
        there = _mapped(opening.box, move)
        counterpart: Counterpart = "wall" if walled_through(other, there) else "opening"
        newer_box = there if side == "older" else opening.box
        found.append(OpeningMatch(opening.tag, opening.size, side, newer_box, counterpart))
    return found


def reconcile(older: Sheet, newer: Sheet, alignment: Alignment) -> list[OpeningMatch]:
    """Every tagged opening of either plan, and whether the other plan draws an opening at its place (box on newer)."""
    if not _square(alignment):
        return []
    from_older = _matches(older, newer, "older", alignment.apply)
    from_newer = _matches(newer, older, "newer", alignment.inverse, from_older)
    return sorted(from_older + from_newer, key=lambda match: (match.counterpart != "wall", match.tag))

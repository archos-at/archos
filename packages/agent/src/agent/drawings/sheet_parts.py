"""One place of a sheet diff split into what a person reads as separate changes: each move, each value, the rest."""

from __future__ import annotations

import functools
import math
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import Literal

import numpy as np

from agent.drawings.sheet_cells import grown
from agent.drawings.sheet_cells import shifted
from agent.drawings.sheet_diff import CELL_MM
from agent.drawings.sheet_diff import MIN_CHANGE_MM
from agent.drawings.sheet_diff import TOLERANCE_CELLS
from agent.drawings.sheet_diff import Change
from agent.drawings.sheet_diff import Diffed
from agent.drawings.sheet_diff import FigureChange
from agent.drawings.sheet_diff import box_before
from agent.drawings.sheet_diff import moved_ends
from agent.drawings.sheet_diff import union
from agent.drawings.sheet_moves import Move
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

PartKind = Literal["moved", "figure", "lines"]
Alone = Literal["removed", "added"]
MAX_INK_BEFORE = 400
INK_REACH_CELLS = 2
CELL_PT = CELL_MM * 72 / 25.4
SAME_INK_SHARE = 0.1


@dataclass(frozen=True)
class Part:
    kind: PartKind
    box: Box
    box_before: Box
    removed_mm: float
    added_mm: float
    figures: tuple[FigureChange, ...] = ()
    move: Move | None = None
    ink_before: tuple[Box, ...] = ()


@dataclass(frozen=True)
class Window:
    rows: slice
    columns: slice

    @classmethod
    def of(cls, box: Box, shape: tuple[int, ...], reach: int = 0) -> Window:
        return cls(
            slice(max(0, int(box[1] / CELL_PT) - reach), min(shape[0], math.ceil(box[3] / CELL_PT) + 1 + reach)),
            slice(max(0, int(box[0] / CELL_PT) - reach), min(shape[1], math.ceil(box[2] / CELL_PT) + 1 + reach)),
        )

    def within(self, outer: Window) -> tuple[slice, slice]:
        def clipped(inner: slice, around: slice) -> slice:
            start = max(inner.start, around.start) - around.start
            return slice(start, max(start, min(inner.stop, around.stop) - around.start))

        return clipped(self.rows, outer.rows), clipped(self.columns, outer.columns)

    def ink_box(self, cells: np.ndarray) -> Box | None:
        rows, columns = np.nonzero(cells)
        if len(rows) == 0:
            return None
        half = CELL_PT / 2
        return (
            (self.columns.start + int(columns.min())) * CELL_PT - half,
            (self.rows.start + int(rows.min())) * CELL_PT - half,
            (self.columns.start + int(columns.max())) * CELL_PT + half,
            (self.rows.start + int(rows.max())) * CELL_PT + half,
        )


@dataclass(frozen=True)
class Cells:
    found: Diffed
    gone: np.ndarray

    @classmethod
    def of(cls, found: Diffed, older: Sheet) -> Cells:
        ends = moved_ends(older, found.alignment)
        columns = np.rint((ends[:, 0] + ends[:, 2]) / 2 / CELL_PT).astype(np.int64)
        rows = np.rint((ends[:, 1] + ends[:, 3]) / 2 / CELL_PT).astype(np.int64)
        near = grown(found.removed, 1)
        inside = (columns >= 0) & (columns < near.shape[1]) & (rows >= 0) & (rows < near.shape[0])
        keep = np.zeros(len(ends), dtype=bool)
        keep[inside] = near[rows[inside], columns[inside]]
        return cls(found, ends[keep])

    def ink_before(self, box: Box) -> tuple[Box, ...]:
        reach = INK_REACH_CELLS * CELL_PT
        mid_x, mid_y = (self.gone[:, 0] + self.gone[:, 2]) / 2, (self.gone[:, 1] + self.gone[:, 3]) / 2
        near = (mid_x >= box[0] - reach) & (mid_x <= box[2] + reach)
        near &= (mid_y >= box[1] - reach) & (mid_y <= box[3] + reach)
        picked = self.gone[near]
        if len(picked) > MAX_INK_BEFORE:
            lengths = np.hypot(picked[:, 2] - picked[:, 0], picked[:, 3] - picked[:, 1])
            picked = picked[np.argsort(-lengths)[:MAX_INK_BEFORE]]
        return tuple((float(a), float(b), float(c), float(d)) for a, b, c, d in picked)


def _common(before: str, after: str) -> tuple[int, int]:
    shortest = min(len(before), len(after))
    prefix = next((index for index in range(shortest) if before[index] != after[index]), shortest)
    rest = shortest - prefix
    suffix = next((index for index in range(rest) if before[-1 - index] != after[-1 - index]), rest)
    return prefix, suffix


def _along(box: Box, direction: Point, start: float, end: float) -> Box:
    x0, y0, x1, y1 = box
    dx, dy = direction
    if abs(dx) >= abs(dy):
        width = x1 - x0
        return (
            (x0 + start * width, y0, x0 + end * width, y1)
            if dx >= 0
            else (x1 - end * width, y0, x1 - start * width, y1)
        )
    height = y1 - y0
    return (
        (x0, y0 + start * height, x1, y0 + end * height)
        if dy >= 0
        else (x0, y1 - end * height, x1, y1 - start * height)
    )


def changed_span(figure: FigureChange) -> Box:
    box = figure.box_after or figure.box_before or figure.span or (*figure.at, *figure.at)
    if figure.kind != "changed" or not figure.before or not figure.after:
        return box
    prefix, suffix = _common(figure.before, figure.after)
    length = len(figure.after)
    return _along(box, figure.direction, prefix / length, max(length - suffix, prefix + 1) / length)


@dataclass
class _Left:
    window: Window
    removed: np.ndarray
    added: np.ndarray

    def consume(self, box: Box, reach: int) -> None:
        rows, columns = Window.of(box, (10**9, 10**9), reach).within(self.window)
        self.removed[rows, columns] = False
        self.added[rows, columns] = False

    def carried(self, found: Diffed, moves: Sequence[Move]) -> None:
        near_removed, near_added = grown(found.removed, TOLERANCE_CELLS), grown(found.added, TOLERANCE_CELLS)
        for move in moves:
            rows, columns = round(move.shift[1] / CELL_PT), round(move.shift[0] / CELL_PT)
            came = _either_way(near_added, rows, columns)[self.window.rows, self.window.columns]
            went = _either_way(near_removed, rows, columns)[self.window.rows, self.window.columns]
            self.removed &= ~came
            self.added &= ~went


def _either_way(cells: np.ndarray, rows: int, columns: int) -> np.ndarray:
    return shifted(cells, rows, columns) | shifted(cells, -rows, -columns)


def _moved_to(
    old: tuple[FigureChange, Box], move: Move, news: Sequence[tuple[FigureChange, Box]], came: set[int]
) -> FigureChange | None:
    reach = 2 * TOLERANCE_CELLS * CELL_PT
    x, y = old[1][0] + move.shift[0], old[1][1] + move.shift[1]
    return next(
        (
            new
            for new, box in news
            if id(new) not in came
            and new.after == old[0].before
            and abs(box[0] - x) <= reach
            and abs(box[1] - y) <= reach
        ),
        None,
    )


def _texts_moved(figures: Sequence[FigureChange], moves: Sequence[Move]) -> set[int]:
    olds = [(figure, box) for figure in figures if figure.before and (box := figure.box_before)]
    news = [(figure, box) for figure in figures if figure.after and (box := figure.box_after)]
    went: set[int] = set()
    came: set[int] = set()
    for move, old in ((move, old) for move in moves for old in olds):
        partner = None if id(old[0]) in went else _moved_to(old, move, news, came)
        if partner is not None:
            went.add(id(old[0]))
            came.add(id(partner))
    return {
        id(figure)
        for figure in figures
        if (figure.kind == "added" or id(figure) in went) and (figure.kind == "removed" or id(figure) in came)
    }


def _label_of(lines: Part | None, stack: tuple[FigureChange, ...]) -> bool:
    if lines is None or _alone(lines) != stack[0].kind:
        return False
    reach = TOLERANCE_CELLS * CELL_PT
    x0, y0, x1, y1 = functools.reduce(union, (changed_span(figure) for figure in stack))
    left, top, right, bottom = lines.box
    return x0 >= left - reach and y0 >= top - reach and x1 <= right + reach and y1 <= bottom + reach


def parts(cells: Cells, change: Change, held: Sequence[Move], claimed: Sequence[Move] = ()) -> tuple[Part, ...]:
    found = cells.found
    window = Window.of(change.box, found.removed.shape)
    left = _Left(
        window, found.removed[window.rows, window.columns].copy(), found.added[window.rows, window.columns].copy()
    )
    for move in (*claimed, *held):
        left.consume(move.box_before, TOLERANCE_CELLS)
        left.consume(move.box_after, TOLERANCE_CELLS)
    left.carried(found, (*claimed, *held))
    for figure in change.figures:
        if figure.span:
            left.consume(figure.span, 1)
    moved_texts = _texts_moved(change.figures, (*claimed, *held))
    stacks = _stacks([figure for figure in change.figures if id(figure) not in moved_texts])
    removed_mm, added_mm = float(left.removed.sum()) * CELL_MM, float(left.added.sum()) * CELL_MM
    lines = None
    if removed_mm + added_mm >= MIN_CHANGE_MM or not (held or stacks or claimed):
        box = window.ink_box(left.removed | left.added) or change.box
        before = box_before(box, found.alignment)
        lines = Part("lines", box, before, round(removed_mm, 1), round(added_mm, 1), (), None, cells.ink_before(box))
    labels = [stack for stack in stacks if _label_of(lines, stack)]
    out = [_moved(cells, move) for move in held]
    out += [_figure(cells, stack) for stack in stacks if not any(stack is label for label in labels)]
    if lines is not None:
        out.append(replace(lines, figures=tuple(figure for label in labels for figure in label)))
    return tuple(out)


def _moved(cells: Cells, move: Move) -> Part:
    box = union(move.box_before, move.box_after)
    before = box_before(box, cells.found.alignment)
    return Part("moved", box, before, move.moved_mm, move.moved_mm, (), move, cells.ink_before(box))


def _figure(cells: Cells, stack: tuple[FigureChange, ...]) -> Part:
    box = functools.reduce(union, (changed_span(figure) for figure in stack))
    was = functools.reduce(union, (figure.box_before or changed_span(figure) for figure in stack))
    return Part("figure", box, box_before(was, cells.found.alignment), 0.0, 0.0, stack, None, cells.ink_before(box))


def _reads_across(figure: FigureChange) -> bool:
    return abs(figure.direction[0]) >= abs(figure.direction[1])


def _stacked(upper: Box, lower: Box, across: bool) -> bool:
    if not across:
        upper, lower = (upper[1], upper[0], upper[3], upper[2]), (lower[1], lower[0], lower[3], lower[2])
    overlap = min(upper[2], lower[2]) - max(upper[0], lower[0])
    gap = max(upper[1], lower[1]) - min(upper[3], lower[3])
    return overlap > 0 and gap <= max(upper[3] - upper[1], lower[3] - lower[1])


def _joins(stack: Sequence[FigureChange], figure: FigureChange) -> bool:
    across = _reads_across(figure)
    return (
        figure.kind != "changed"
        and all(member.kind == figure.kind and _reads_across(member) == across for member in stack)
        and any(_stacked(changed_span(member), changed_span(figure), across) for member in stack)
    )


def _stacks(figures: Sequence[FigureChange]) -> list[tuple[FigureChange, ...]]:
    stacks: list[list[FigureChange]] = []
    for figure in sorted(figures, key=lambda figure: (changed_span(figure)[1], changed_span(figure)[0])):
        home = next((stack for stack in stacks if _joins(stack, figure)), None)
        if home is None:
            stacks.append([figure])
        else:
            home.append(figure)
    return [tuple(stack) for stack in stacks]


def _alone(part: Part) -> Alone | None:
    if part.kind != "lines":
        return None
    if part.added_mm < MIN_CHANGE_MM / 2 <= part.removed_mm:
        return "removed"
    if part.removed_mm < MIN_CHANGE_MM / 2 <= part.added_mm:
        return "added"
    return None


def _same_thing(gone: Part, new: Part) -> bool:
    reach = TOLERANCE_CELLS * CELL_PT
    sizes = all(abs((gone.box[i + 2] - gone.box[i]) - (new.box[i + 2] - new.box[i])) <= reach for i in (0, 1))
    one_axis = any(abs(gone.box[i] - new.box[i]) <= reach for i in (0, 1))
    ink = abs(gone.removed_mm - new.added_mm) <= max(TOLERANCE_CELLS * CELL_MM, SAME_INK_SHARE * gone.removed_mm)
    return sizes and one_axis and ink


def _carried(cells: Cells, gone: Part, new: Part) -> Part:
    was, now = _centre(gone.box), _centre(new.box)
    return _moved(cells, Move(gone.box, new.box, (now[0] - was[0], now[1] - was[1]), gone.removed_mm))


def _paired(cells: Cells, found: list[Part]) -> list[Part]:
    gone = [part for part in found if _alone(part) == "removed"]
    new = [part for part in found if _alone(part) == "added"]
    candidates = sorted(
        ((one, other) for one in gone for other in new if _same_thing(one, other)),
        key=lambda pair: math.dist(_centre(pair[0].box), _centre(pair[1].box)),
    )
    carried: dict[int, Part] = {}
    used: set[int] = set()
    for one, other in candidates:
        if id(one) in used or id(other) in used:
            continue
        used |= {id(one), id(other)}
        carried[id(one)] = _carried(cells, one, other)
    return [carried.get(id(part), part) for part in found if id(part) not in used or id(part) in carried]


def _inside(point: Point, box: Box) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]


def _home(point: Point, changes: Sequence[Change]) -> int | None:
    return next((index for index, change in enumerate(changes) if _inside(point, change.box)), None)


def split(cells: Cells, changes: Sequence[Change], moves: Sequence[Move]) -> list[Part]:
    held: dict[int, list[Move]] = defaultdict(list)
    claimed: dict[int, list[Move]] = defaultdict(list)
    for move in moves:
        home = _home(_centre(move.box_after), changes)
        if home is None:
            continue
        held[home].append(move)
        left = [index for index, change in enumerate(changes) if _inside(_centre(move.box_before), change.box)]
        for index in (index for index in left if index != home):
            claimed[index].append(move)
    found = [part for index, change in enumerate(changes) for part in parts(cells, change, held[index], claimed[index])]
    return _paired(cells, found)


def _centre(box: Box) -> Point:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2

"""One place of a sheet diff split into what a person reads as separate changes: each move, each value, the rest."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

import numpy as np

from agent.drawings.sheet_cells import grown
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
MAX_INK_BEFORE = 400
INK_REACH_CELLS = 2
CELL_PT = CELL_MM * 72 / 25.4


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


def parts(cells: Cells, change: Change, held: Sequence[Move], claimed: Sequence[Move] = ()) -> tuple[Part, ...]:
    found = cells.found
    window = Window.of(change.box, found.removed.shape)
    left = _Left(
        window, found.removed[window.rows, window.columns].copy(), found.added[window.rows, window.columns].copy()
    )
    for move in (*claimed, *held):
        left.consume(move.box_before, TOLERANCE_CELLS)
        left.consume(move.box_after, TOLERANCE_CELLS)
    out = [_moved(cells, move) for move in held]
    for figure in change.figures:
        if figure.span:
            left.consume(figure.span, 1)
        out.append(_figure(cells, figure))
    removed_mm, added_mm = float(left.removed.sum()) * CELL_MM, float(left.added.sum()) * CELL_MM
    if removed_mm + added_mm >= MIN_CHANGE_MM or not out:
        box = window.ink_box(left.removed | left.added) or change.box
        before = box_before(box, found.alignment)
        out.append(
            Part("lines", box, before, round(removed_mm, 1), round(added_mm, 1), (), None, cells.ink_before(box))
        )
    return tuple(out)


def _moved(cells: Cells, move: Move) -> Part:
    box = union(move.box_before, move.box_after)
    before = box_before(box, cells.found.alignment)
    return Part("moved", box, before, move.moved_mm, move.moved_mm, (), move, cells.ink_before(box))


def _figure(cells: Cells, figure: FigureChange) -> Part:
    box = changed_span(figure)
    before = box_before(figure.box_before or box, cells.found.alignment)
    return Part("figure", box, before, 0.0, 0.0, (figure,), None, cells.ink_before(box))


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
    return [part for index, change in enumerate(changes) for part in parts(cells, change, held[index], claimed[index])]


def _centre(box: Box) -> Point:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2

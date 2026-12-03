from __future__ import annotations

import itertools
import math
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings.sheet_cells import components
from agent.drawings.sheet_cells import grown
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point

JOIN_CELLS = 3
MIN_MOVED_MM = 8.0
MOVED_SHARE = 0.8
MAX_MOVES = 24
MAX_WINDOW_CELLS = 600
SAME_PLACE_SHARE = 0.5
PT_PER_MM = 72 / 25.4


@dataclass(frozen=True)
class Move:
    box_before: Box
    box_after: Box
    shift: Point
    moved_mm: float

    @property
    def shift_mm(self) -> Point:
        return round(self.shift[0] / PT_PER_MM, 1), round(self.shift[1] / PT_PER_MM, 1)


@dataclass(frozen=True)
class _Cells:
    tolerance: int
    cell_mm: float

    @property
    def cell_pt(self) -> float:
        return self.cell_mm * PT_PER_MM


@dataclass(frozen=True)
class _Target:
    shape: tuple[int, int]
    near: np.ndarray
    exact: np.ndarray

    @classmethod
    def of(cls, added: np.ndarray, tolerance: int) -> _Target:
        shape = (2 * added.shape[0], 2 * added.shape[1])
        near = np.fft.rfft2(grown(added, tolerance).astype(np.float64), shape)
        return cls(shape, near, np.fft.rfft2(added.astype(np.float64), shape))

    def scores(self, piece: np.ndarray, spectrum: np.ndarray) -> np.ndarray:
        found = np.fft.irfft2(spectrum * np.conj(np.fft.rfft2(piece.astype(np.float64), self.shape)), self.shape)
        return np.rint(found).astype(np.int64)


@dataclass(frozen=True)
class _Candidate:
    target: _Target
    piece: np.ndarray
    top: int
    left: int


def _signed(index: int, size: int) -> int:
    return index if index < size // 2 else index - size


def _only_shift(scores: np.ndarray, needed: int, tolerance: int) -> tuple[int, int] | None:
    row, column = (int(v) for v in np.unravel_index(int(np.argmax(scores)), scores.shape))
    if scores[row, column] < needed:
        return None
    rest = np.roll(scores, (-row, -column), axis=(0, 1))
    near = 2 * tolerance + 1
    for rows in (slice(0, near + 1), slice(-near, None)):
        for columns in (slice(0, near + 1), slice(-near, None)):
            rest[rows, columns] = 0
    return None if rest.max() >= needed else (row, column)


def _sharpest(scores: np.ndarray, row: int, column: int, tolerance: int) -> tuple[int, int]:
    around = [
        ((row + dr) % scores.shape[0], (column + dc) % scores.shape[1])
        for dr in range(-tolerance, tolerance + 1)
        for dc in range(-tolerance, tolerance + 1)
    ]
    best = max(around, key=lambda place: scores[place])
    return _signed(best[0], scores.shape[0]), _signed(best[1], scores.shape[1])


def _pieces(removed: np.ndarray, cell_mm: float) -> list[np.ndarray]:
    found = []
    for members in components(grown(removed, JOIN_CELLS)):
        piece = np.zeros_like(removed)
        rows, columns = zip(*members, strict=True)
        piece[list(rows), list(columns)] = True
        found.append(piece & removed)
    return sorted((piece for piece in found if piece.sum() * cell_mm >= MIN_MOVED_MM), key=lambda p: -int(p.sum()))


def _cell_box(piece: np.ndarray, top: int, left: int, cell_pt: float) -> Box:
    rows, columns = np.nonzero(piece)
    return (
        (left + int(columns.min())) * cell_pt,
        (top + int(rows.min())) * cell_pt,
        (left + int(columns.max()) + 1) * cell_pt,
        (top + int(rows.max()) + 1) * cell_pt,
    )


def _candidates(removed: np.ndarray, added: np.ndarray, boxes: Sequence[Box], cells: _Cells) -> Iterator[_Candidate]:
    for box in boxes:
        top, left = max(0, int(box[1] / cells.cell_pt)), max(0, int(box[0] / cells.cell_pt))
        bottom, right = math.ceil(box[3] / cells.cell_pt) + 1, math.ceil(box[2] / cells.cell_pt) + 1
        if max(bottom - top, right - left) > MAX_WINDOW_CELLS:
            continue
        pieces = _pieces(removed[top:bottom, left:right], cells.cell_mm)
        window = added[top:bottom, left:right]
        if not pieces or not window.any():
            continue
        target = _Target.of(window, cells.tolerance)
        yield from (_Candidate(target, piece, top, left) for piece in pieces)


def _move(candidate: _Candidate, cells: _Cells) -> Move | None:
    target, piece = candidate.target, candidate.piece
    size = int(piece.sum())
    found = _only_shift(target.scores(piece, target.near), math.ceil(MOVED_SHARE * size), cells.tolerance)
    if found is None:
        return None
    rows, columns = _sharpest(target.scores(piece, target.exact), *found, cells.tolerance)
    before = _cell_box(piece, candidate.top, candidate.left, cells.cell_pt)
    dx, dy = columns * cells.cell_pt, rows * cells.cell_pt
    return Move(
        before, (before[0] + dx, before[1] + dy, before[2] + dx, before[3] + dy), (dx, dy), size * cells.cell_mm
    )


def measured(
    removed: np.ndarray, added: np.ndarray, boxes: Sequence[Box], tolerance: int, cell_mm: float
) -> tuple[Move, ...]:
    cells = _Cells(tolerance, cell_mm)
    tried = itertools.islice(_candidates(removed, added, boxes, cells), MAX_MOVES)
    found = [move for candidate in tried if (move := _move(candidate, cells)) is not None]
    return tuple(sorted(_one_each(found), key=lambda move: -move.moved_mm))


def _shared(one: Box, other: Box) -> float:
    width = min(one[2], other[2]) - max(one[0], other[0])
    height = min(one[3], other[3]) - max(one[1], other[1])
    if width <= 0 or height <= 0:
        return 0.0
    smaller = min((one[2] - one[0]) * (one[3] - one[1]), (other[2] - other[0]) * (other[3] - other[1]))
    return width * height / smaller if smaller > 0 else 0.0


def _one_each(found: Sequence[Move]) -> list[Move]:
    kept: list[Move] = []
    for move in sorted(found, key=lambda move: math.hypot(*move.shift)):
        if all(_shared(move.box_after, other.box_after) < SAME_PLACE_SHARE for other in kept):
            kept.append(move)
    return kept

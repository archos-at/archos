from __future__ import annotations

import cmath
import math
import random
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

import numpy as np

from agent.drawings import sheet_moves
from agent.drawings.sheet_cells import components
from agent.drawings.sheet_cells import grown
from agent.drawings.sheet_figures import classify
from agent.drawings.sheet_moves import Move
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

CELL_MM = 0.5
TOLERANCE_CELLS = 2
BLOCK_CELLS = 8
MIN_CHANGE_MM = 4.0
MAX_CHANGED_SHARE = 0.35
MAX_CHANGES = 40
ANCHOR_TOLERANCE_SHARE = 0.003
MIN_ANCHORS = 3
MIN_POINTS_APART_SHARE = 0.05
RANSAC_ROUNDS = 400
SAME_PAGE_SHARE = 0.01
FIGURE_CELL_PT = 24.0
CHAIN_REACH_MM = 30.0
CHAIN_OFFSET_HEIGHTS = 0.5
MEASURED = ("dimension", "level_mark", "opening_size")
_PT_PER_MM = 72 / 25.4
_SAMPLE_CHUNK = 200_000

AlignmentSource = Literal["figures", "same_page", "points"]
FigureChangeKind = Literal["changed", "added", "removed"]
ChangeKind = Literal["added", "removed", "changed"]
Pair = tuple[complex, complex]


@dataclass(frozen=True)
class Alignment:
    scale: float
    rotation_deg: float
    shift: Point
    source: AlignmentSource
    anchors: int
    agreeing: int
    residual_pt: float
    agreeing_texts: tuple[str, ...] = ()

    @property
    def factor(self) -> complex:
        return cmath.rect(self.scale, math.radians(self.rotation_deg))

    def apply(self, point: Point) -> Point:
        moved = self.factor * complex(*point) + complex(*self.shift)
        return moved.real, moved.imag

    def inverse(self, point: Point) -> Point:
        moved = (complex(*point) - complex(*self.shift)) / self.factor
        return moved.real, moved.imag


@dataclass(frozen=True)
class NotAligned:
    reason: str
    remedy: str
    anchors: int


@dataclass(frozen=True)
class FigureChange:
    kind: FigureChangeKind
    before: str | None
    after: str | None
    at: Point
    span: Box | None = None
    box_after: Box | None = None
    box_before: Box | None = None
    direction: Point = (1.0, 0.0)


@dataclass(frozen=True)
class Change:
    kind: ChangeKind
    box: Box
    box_before: Box
    removed_mm: float
    added_mm: float
    figures: tuple[FigureChange, ...]


@dataclass(frozen=True)
class SheetDiff:
    alignment: Alignment
    changes: tuple[Change, ...]
    more: int
    removed_mm: float
    added_mm: float
    ignored: tuple[Box, ...]
    moves: tuple[Move, ...] = ()


@dataclass(frozen=True)
class TooDifferent:
    alignment: Alignment
    changed_share: float


def _key(figure: Figure) -> str:
    return " ".join(figure.text.split())


def _printed_once(figures: Sequence[Figure]) -> dict[str, Figure]:
    seen: dict[str, list[Figure]] = defaultdict(list)
    for figure in figures:
        seen[_key(figure)].append(figure)
    return {key: found[0] for key, found in seen.items() if key and len(found) == 1}


def _shared_anchors(older: Sheet, newer: Sheet) -> tuple[list[str], list[Pair]]:
    a_once, b_once = _printed_once(older.figures), _printed_once(newer.figures)
    shared = sorted(set(a_once) & set(b_once))
    return shared, [(complex(*a_once[key].centre), complex(*b_once[key].centre)) for key in shared]


def _fit(pairs: Sequence[Pair]) -> tuple[complex, complex]:
    mean_a = sum(a for a, _ in pairs) / len(pairs)
    mean_b = sum(b for _, b in pairs) / len(pairs)
    spread = sum(abs(a - mean_a) ** 2 for a, _ in pairs)
    if spread == 0:
        return complex(1, 0), mean_b - mean_a
    factor = sum((b - mean_b) * (a - mean_a).conjugate() for a, b in pairs) / spread
    return factor, mean_b - factor * mean_a


def _agreeing(pairs: Sequence[Pair], first: int, second: int, tolerance: float) -> list[int]:
    (a1, b1), (a2, b2) = pairs[first], pairs[second]
    if abs(a2 - a1) < tolerance * 4:
        return []
    factor = (b2 - b1) / (a2 - a1)
    if not 0.1 <= abs(factor) <= 10:
        return []
    shift = b1 - factor * a1
    return [index for index, (a, b) in enumerate(pairs) if abs(factor * a + shift - b) <= tolerance]


def _most_agreeing(pairs: Sequence[Pair], tolerance: float, seed: int) -> list[int]:
    candidates = [(i, j) for i in range(len(pairs)) for j in range(i + 1, len(pairs))]
    if len(candidates) > RANSAC_ROUNDS:
        candidates = random.Random(seed).sample(candidates, RANSAC_ROUNDS)
    return max((_agreeing(pairs, i, j, tolerance) for i, j in candidates), key=len, default=[])


def _same_size(older: Sheet, newer: Sheet) -> bool:
    return (
        abs(older.width_pt - newer.width_pt) <= SAME_PAGE_SHARE * newer.width_pt
        and abs(older.height_pt - newer.height_pt) <= SAME_PAGE_SHARE * newer.height_pt
    )


def align(older: Sheet, newer: Sheet, seed: int = 7) -> Alignment | NotAligned:
    shared, pairs = _shared_anchors(older, newer)
    tolerance = ANCHOR_TOLERANCE_SHARE * math.hypot(newer.width_pt, newer.height_pt)
    best = _most_agreeing(pairs, tolerance, seed)
    if len(best) >= MIN_ANCHORS:
        factor, shift = _fit([pairs[k] for k in best])
        return Alignment(
            scale=abs(factor),
            rotation_deg=math.degrees(cmath.phase(factor)),
            shift=(shift.real, shift.imag),
            source="figures",
            anchors=len(pairs),
            agreeing=len(best),
            residual_pt=max(abs(factor * pairs[k][0] + shift - pairs[k][1]) for k in best),
            agreeing_texts=tuple(shared[k] for k in best),
        )
    if _same_size(older, newer):
        return Alignment(1.0, 0.0, (0.0, 0.0), "same_page", len(pairs), len(best), 0.0)
    return NotAligned(
        reason=(
            f"the two sheets share {len(pairs)} figure(s) printed once on each, and no {MIN_ANCHORS} of them agree on "
            "one placement; the pages differ in size"
        ),
        remedy="compare a region the two sheets have in common, or name points that are the same on both",
        anchors=len(pairs),
    )


def align_by_points(
    older: Sheet, newer: Sheet, older_points: tuple[Point, Point], newer_points: tuple[Point, Point]
) -> Alignment | NotAligned:
    """Lay the older sheet on the newer through two points a person named on each, given as shares of the page.
    The texts both sheets print once that land within the anchor tolerance are counted as agreeing; the largest
    of their deviations is the residual."""
    a1, a2 = (complex(*older.point(point)) for point in older_points)
    b1, b2 = (complex(*newer.point(point)) for point in newer_points)
    if (
        min(
            abs(a2 - a1) / math.hypot(older.width_pt, older.height_pt),
            abs(b2 - b1) / math.hypot(newer.width_pt, newer.height_pt),
        )
        < MIN_POINTS_APART_SHARE
    ):
        return NotAligned(
            reason="the two points lie too close together to fix a placement",
            remedy="pick two grid intersections far apart, the same two on both sheets",
            anchors=0,
        )
    factor = (b2 - b1) / (a2 - a1)
    if not 0.1 <= abs(factor) <= 10:
        return NotAligned(
            reason="the two pairs of points differ in scale by more than ten times",
            remedy="pick the same two grid intersections on both sheets",
            anchors=0,
        )
    shift = b1 - factor * a1
    shared, pairs = _shared_anchors(older, newer)
    tolerance = ANCHOR_TOLERANCE_SHARE * math.hypot(newer.width_pt, newer.height_pt)
    deviations = [(index, abs(factor * a + shift - b)) for index, (a, b) in enumerate(pairs)]
    agreeing = [(index, off) for index, off in deviations if off <= tolerance]
    return Alignment(
        scale=abs(factor),
        rotation_deg=math.degrees(cmath.phase(factor)),
        shift=(shift.real, shift.imag),
        source="points",
        anchors=len(pairs),
        agreeing=len(agreeing),
        residual_pt=max((off for _, off in agreeing), default=0.0),
        agreeing_texts=tuple(shared[index] for index, _ in agreeing),
    )


def share_matrix(alignment: Alignment, older: Sheet, newer: Sheet) -> list[float]:
    factor = alignment.factor
    return [
        factor.real * older.width_pt / newer.width_pt,
        factor.imag * older.width_pt / newer.height_pt,
        -factor.imag * older.height_pt / newer.width_pt,
        factor.real * older.height_pt / newer.height_pt,
        alignment.shift[0] / newer.width_pt,
        alignment.shift[1] / newer.height_pt,
    ]


def _ends(sheet: Sheet) -> np.ndarray:
    return np.frombuffer(sheet.segments.coords, dtype=np.float64).reshape(-1, 4)


def moved_ends(sheet: Sheet, alignment: Alignment) -> np.ndarray:
    ends = _ends(sheet).copy()
    for column in (0, 2):
        moved = alignment.factor * (ends[:, column] + 1j * ends[:, column + 1]) + complex(*alignment.shift)
        ends[:, column], ends[:, column + 1] = moved.real, moved.imag
    return ends


def _chunks(steps: np.ndarray) -> list[tuple[int, int]]:
    bounds, start, budget = [], 0, 0
    for index, count in enumerate(steps.tolist()):
        if budget and budget + count > _SAMPLE_CHUNK:
            bounds.append((start, index))
            start, budget = index, 0
        budget += count
    return [*bounds, (start, len(steps))] if len(steps) else bounds


def _mark_samples(cells: np.ndarray, chunk: np.ndarray, counts: np.ndarray, cell_pt: float) -> None:
    owner = np.repeat(np.arange(len(chunk)), counts)
    offsets = np.arange(int(counts.sum())) - np.repeat(np.cumsum(counts) - counts, counts)
    fraction = offsets / np.maximum(np.repeat(counts, counts) - 1, 1)
    x = chunk[owner, 0] + (chunk[owner, 2] - chunk[owner, 0]) * fraction
    y = chunk[owner, 1] + (chunk[owner, 3] - chunk[owner, 1]) * fraction
    columns, rows = np.rint(x / cell_pt).astype(np.int64), np.rint(y / cell_pt).astype(np.int64)
    inside = (columns >= 0) & (columns < cells.shape[1]) & (rows >= 0) & (rows < cells.shape[0])
    cells[rows[inside], columns[inside]] = True


def _drawn_cells(ends: np.ndarray, shape: tuple[int, int], cell_pt: float) -> np.ndarray:
    cells = np.zeros(shape, dtype=bool)
    lengths = np.hypot(ends[:, 2] - ends[:, 0], ends[:, 3] - ends[:, 1])
    steps = np.ceil(lengths / (cell_pt / 2)).astype(np.int64) + 1
    for start, stop in _chunks(steps):
        _mark_samples(cells, ends[start:stop], steps[start:stop], cell_pt)
    return cells


def _blocks(cells: np.ndarray) -> np.ndarray:
    rows, columns = math.ceil(cells.shape[0] / BLOCK_CELLS), math.ceil(cells.shape[1] / BLOCK_CELLS)
    padded = np.zeros((rows * BLOCK_CELLS, columns * BLOCK_CELLS), dtype=np.int32)
    padded[: cells.shape[0], : cells.shape[1]] = cells
    return padded.reshape(rows, BLOCK_CELLS, columns, BLOCK_CELLS).sum(axis=(1, 3))


def _in_box(point: Point, box: Box) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]


@dataclass
class _Placed:
    figures: list[tuple[Figure, Point]]
    reach: list[float]
    cells: dict[tuple[int, int], list[int]]
    claimed: set[int]

    @classmethod
    def of(cls, older: Sheet, alignment: Alignment) -> _Placed:
        figures = [(figure, alignment.apply(figure.centre)) for figure in older.figures]
        cells: dict[tuple[int, int], list[int]] = defaultdict(list)
        for index, (_, at) in enumerate(figures):
            cells[(int(at[0] // FIGURE_CELL_PT), int(at[1] // FIGURE_CELL_PT))].append(index)
        reach = [max(figure.height * alignment.scale, 2.0) for figure, _ in figures]
        return cls(figures, reach, dict(cells), set())

    def near(self, point: Point) -> list[int]:
        cx, cy = int(point[0] // FIGURE_CELL_PT), int(point[1] // FIGURE_CELL_PT)
        found = (self.cells.get((cx + dx, cy + dy), ()) for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        return [index for cell in found for index in cell if index not in self.claimed]

    def same(self, figure: Figure) -> int | None:
        key = _key(figure)
        return next(
            (
                i
                for i in self.near(figure.centre)
                if _key(self.figures[i][0]) == key and math.dist(self.figures[i][1], figure.centre) <= self.reach[i]
            ),
            None,
        )

    def nearest(self, figure: Figure) -> int | None:
        close = [
            i
            for i in self.near(figure.centre)
            if math.dist(self.figures[i][1], figure.centre) <= 1.5 * max(self.reach[i], figure.height)
        ]
        return min(close, key=lambda i: math.dist(self.figures[i][1], figure.centre), default=None)

    def on_chain(self, figure: Figure, *, same_text: bool) -> int | None:
        kind = classify(figure)
        if kind not in MEASURED:
            return None
        key, (dx, dy) = _key(figure), _unit(figure.direction)
        reach = CHAIN_REACH_MM * _PT_PER_MM
        found = []
        for index, (before, at) in enumerate(self.figures):
            if index in self.claimed or before.angle != figure.angle or classify(before) != kind:
                continue
            if (_key(before) == key) != same_text:
                continue
            ox, oy = figure.centre[0] - at[0], figure.centre[1] - at[1]
            along, across = abs(ox * dx + oy * dy), abs(ox * dy - oy * dx)
            if along <= reach and across <= CHAIN_OFFSET_HEIGHTS * max(figure.height, self.reach[index]):
                found.append((along, index))
        return min(found, default=(0.0, None))[1]

    def claim(self, index: int | None) -> bool:
        if index is not None:
            self.claimed.add(index)
        return index is not None


def _unit(direction: Point) -> Point:
    length = math.hypot(*direction)
    return (direction[0] / length, direction[1] / length) if length else (1.0, 0.0)


def _figure_changes(older: Sheet, newer: Sheet, alignment: Alignment) -> list[FigureChange]:
    placed = _Placed.of(older, alignment)
    left = [figure for figure in newer.figures if not placed.claim(placed.same(figure))]
    left = [figure for figure in left if not placed.claim(placed.on_chain(figure, same_text=True))]
    changes = []
    for figure in left:
        partner = placed.nearest(figure)
        if partner is None:
            partner = placed.on_chain(figure, same_text=False)
        if partner is None:
            changes.append(
                FigureChange("added", None, _key(figure), figure.centre, figure.box, figure.box, None, figure.direction)
            )
            continue
        placed.claimed.add(partner)
        before = placed.figures[partner][0]
        was = _moved(before.box, alignment)
        span = union(figure.box, was)
        changes.append(
            FigureChange("changed", _key(before), _key(figure), figure.centre, span, figure.box, was, figure.direction)
        )
    gone = [(figure, at) for index, (figure, at) in enumerate(placed.figures) if index not in placed.claimed]
    removed = []
    for figure, at in gone:
        if _key(figure):
            was = _moved(figure.box, alignment)
            removed.append(FigureChange("removed", _key(figure), None, at, was, None, was, figure.direction))
    return changes + removed


def _moved(box: Box, alignment: Alignment) -> Box:
    corners = [alignment.apply(p) for p in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3]))]
    xs, ys = [p[0] for p in corners], [p[1] for p in corners]
    return min(xs), min(ys), max(xs), max(ys)


def union(a: Box, b: Box) -> Box:
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


def box_before(box: Box, alignment: Alignment) -> Box:
    corners = [alignment.inverse(p) for p in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3]))]
    xs, ys = [p[0] for p in corners], [p[1] for p in corners]
    return min(xs), min(ys), max(xs), max(ys)


def _ignored(sheet: Sheet, ignore: Sequence[Sequence[float]]) -> tuple[Box, ...]:
    return tuple((*sheet.point((x, y)), *sheet.point((x + w, y + h))) for x, y, w, h in ignore)


def _blank(cells: np.ndarray, boxes: Sequence[Box], cell_pt: float) -> None:
    for x0, y0, x1, y1 in boxes:
        rows = slice(max(0, int(y0 / cell_pt)), min(cells.shape[0], math.ceil(y1 / cell_pt) + 1))
        columns = slice(max(0, int(x0 / cell_pt)), min(cells.shape[1], math.ceil(x1 / cell_pt) + 1))
        cells[rows, columns] = False


def _kind(figures: Sequence[FigureChange], removed_mm: float, added_mm: float) -> ChangeKind:
    kinds = {figure.kind for figure in figures}
    if "changed" in kinds:
        return "changed"
    if removed_mm < MIN_CHANGE_MM / 2 and kinds <= {"added"}:
        return "added"
    if added_mm < MIN_CHANGE_MM / 2 and kinds <= {"removed"}:
        return "removed"
    return "changed"


@dataclass(frozen=True)
class _Raster:
    removed: np.ndarray
    added: np.ndarray
    removed_blocks: np.ndarray
    added_blocks: np.ndarray
    block_pt: float
    changed_share: float
    drawn: sheet_moves.Drawn


def _raster(older: Sheet, newer: Sheet, alignment: Alignment, ignored: Sequence[Box]) -> _Raster:
    cell_pt = CELL_MM * _PT_PER_MM
    shape = (math.ceil(newer.height_pt / cell_pt) + 1, math.ceil(newer.width_pt / cell_pt) + 1)
    before = _drawn_cells(moved_ends(older, alignment), shape, cell_pt)
    after = _drawn_cells(_ends(newer), shape, cell_pt)
    _blank(before, ignored, cell_pt)
    _blank(after, ignored, cell_pt)
    removed, added = before & ~grown(after, TOLERANCE_CELLS), after & ~grown(before, TOLERANCE_CELLS)
    drawn = int(before.sum() + after.sum())
    share = float(removed.sum() + added.sum()) / drawn if drawn else 0.0
    drawn_cells = sheet_moves.Drawn(before, after)
    return _Raster(removed, added, _blocks(removed), _blocks(added), BLOCK_CELLS * cell_pt, share, drawn_cells)


def _marked(raster: _Raster, figures: Sequence[FigureChange]) -> np.ndarray:
    marked = grown((raster.removed_blocks + raster.added_blocks) > 0, 1)
    for change in figures:
        x0, y0, x1, y1 = change.span or (*change.at, *change.at)
        rows = slice(max(0, int(y0 // raster.block_pt)), max(0, min(marked.shape[0], int(y1 // raster.block_pt) + 1)))
        columns = slice(
            max(0, int(x0 // raster.block_pt)), max(0, min(marked.shape[1], int(x1 // raster.block_pt) + 1))
        )
        marked[rows, columns] = True
    return marked


def _place(
    members: Sequence[tuple[int, int]], raster: _Raster, newer: Sheet, alignment: Alignment, figures: list[FigureChange]
) -> Change | None:
    removed_mm = sum(int(raster.removed_blocks[r, c]) for r, c in members) * CELL_MM
    added_mm = sum(int(raster.added_blocks[r, c]) for r, c in members) * CELL_MM
    rows, columns = [r for r, _ in members], [c for _, c in members]
    box = (
        min(columns) * raster.block_pt,
        min(rows) * raster.block_pt,
        min((max(columns) + 1) * raster.block_pt, newer.width_pt),
        min((max(rows) + 1) * raster.block_pt, newer.height_pt),
    )
    inside = [change for change in figures if _in_box(change.at, box)]
    if removed_mm + added_mm < MIN_CHANGE_MM and not inside:
        return None
    for change in inside:
        figures.remove(change)
    return Change(
        kind=_kind(inside, removed_mm, added_mm),
        box=box,
        box_before=box_before(box, alignment),
        removed_mm=round(removed_mm, 1),
        added_mm=round(added_mm, 1),
        figures=tuple(inside),
    )


@dataclass(frozen=True)
class Diffed:
    alignment: Alignment
    changes: tuple[Change, ...]
    removed: np.ndarray
    added: np.ndarray
    ignored: tuple[Box, ...]
    drawn: sheet_moves.Drawn

    @property
    def removed_mm(self) -> float:
        return round(float(self.removed.sum()) * CELL_MM, 1)

    @property
    def added_mm(self) -> float:
        return round(float(self.added.sum()) * CELL_MM, 1)

    def moves(self, boxes: Sequence[Box]) -> tuple[Move, ...]:
        return sheet_moves.measured(self.removed, self.added, boxes, TOLERANCE_CELLS, CELL_MM, self.drawn)


def diff(
    older: Sheet,
    newer: Sheet,
    alignment: Alignment,
    ignore: Sequence[Sequence[float]] = (),
    max_share: float = MAX_CHANGED_SHARE,
) -> Diffed | TooDifferent:
    ignored = _ignored(newer, ignore)
    raster = _raster(older, newer, alignment, ignored)
    if raster.changed_share > max_share:
        return TooDifferent(alignment, raster.changed_share)
    figures = [
        change for change in _figure_changes(older, newer, alignment) if not any(_in_box(change.at, b) for b in ignored)
    ]
    placed = [_place(members, raster, newer, alignment, figures) for members in components(_marked(raster, figures))]
    changes = sorted(
        (change for change in placed if change is not None),
        key=lambda change: -(len(change.figures) * 20 + change.removed_mm + change.added_mm),
    )
    return Diffed(alignment, tuple(changes), raster.removed, raster.added, ignored, raster.drawn)


def compare(
    older: Sheet, newer: Sheet, alignment: Alignment, ignore: Sequence[Sequence[float]] = ()
) -> SheetDiff | TooDifferent:
    found = diff(older, newer, alignment, ignore)
    if isinstance(found, TooDifferent):
        return found
    kept = found.changes[:MAX_CHANGES]
    return SheetDiff(
        alignment=alignment,
        changes=kept,
        more=max(0, len(found.changes) - MAX_CHANGES),
        removed_mm=found.removed_mm,
        added_mm=found.added_mm,
        ignored=found.ignored,
        moves=found.moves([change.box for change in kept]),
    )

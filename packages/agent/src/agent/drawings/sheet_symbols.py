from __future__ import annotations

import math
import time
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from shapely.strtree import STRtree

from agent.drawings import sheet_lines
from agent.drawings import sheet_probe
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

MAX_SYMBOL_PT = 80.0
MIN_SYMBOL_PT = 3.0
MIN_SIDE_PT = 1.0
MAX_SYMBOL_LINE_PT = 60.0
TOUCH_PT = 0.75
NEAR_POINT_PT = 6.0
MIN_LINES = 2
MIN_PEN_SHARE = 0.05
LINES_PER_TILE = 60_000
TILE_REACH_PT = MAX_SYMBOL_PT + MAX_SYMBOL_LINE_PT + 1.0
READ_BUDGET_S = 45.0
WINDOWS_PT = (MAX_SYMBOL_PT, 40.0, 25.0, 15.0)


def _wall_weight(widths: np.ndarray, lengths: np.ndarray) -> float | None:
    long = lengths > MAX_SYMBOL_LINE_PT
    if not long.any():
        return None
    weights, at = np.unique(widths[long], return_inverse=True)
    return float(weights[np.argmax(np.bincount(at, weights=lengths[long]))])


def _pens(widths: np.ndarray, lengths: np.ndarray) -> np.ndarray:
    short = lengths <= MAX_SYMBOL_LINE_PT
    weights, at = np.unique(widths[short], return_inverse=True)
    inked = np.bincount(at, weights=lengths[short]) if len(weights) else np.zeros(0)
    return weights[inked >= MIN_PEN_SHARE * inked.sum()]


def _thin(sheet: Sheet) -> float:
    kept = sheet.memo.get("symbol_weight")
    if kept is None:
        table = sheet.segments
        stroked = (np.frombuffer(table.flags, dtype=np.uint8) & 2) == 0
        widths = np.frombuffer(table.widths, dtype=np.float32)[stroked]
        ends = np.frombuffer(table.coords, dtype=np.float64).reshape(-1, 4)[stroked]
        lengths = np.hypot(ends[:, 2] - ends[:, 0], ends[:, 3] - ends[:, 1])
        kept = float(np.median(widths)) if len(widths) else 0.0
        wall = _wall_weight(widths, lengths)
        pens = _pens(widths, lengths)
        lighter = pens[pens < wall - 1e-6] if wall is not None else pens[:0]
        if len(lighter):
            kept = min(kept, float(lighter.max()))
        sheet.memo["symbol_weight"] = kept
    return kept


def _drawn(sheet: Sheet, index: int) -> bool:
    table = sheet.segments
    x0, y0, x1, y1 = table.ends(index)
    length = math.hypot(x1 - x0, y1 - y0)
    return (
        0.0 < length <= MAX_SYMBOL_LINE_PT
        and not table.flags[index] & 2
        and table.widths[index] <= _thin(sheet) + 1e-6
        and not sheet_lines.faint(sheet, index)
    )


def _groups(sheet: Sheet, indices: Sequence[int]) -> list[list[int]]:
    if not indices:
        return []
    from scipy.sparse import coo_array
    from scipy.sparse.csgraph import connected_components
    from shapely import linestrings

    table = sheet.segments
    lines = linestrings(np.asarray([table.ends(index) for index in indices], dtype=float).reshape(-1, 2, 2))
    pairs = STRtree(lines).query(lines, predicate="dwithin", distance=TOUCH_PT)
    touching = coo_array((np.ones(pairs.shape[1], dtype=np.int8), (pairs[0], pairs[1])), shape=(len(indices),) * 2)
    _, label = connected_components(touching, directed=False)
    grouped: dict[int, list[int]] = defaultdict(list)
    for number, index in enumerate(indices):
        grouped[int(label[number])].append(index)
    return list(grouped.values())


def _box(sheet: Sheet, group: Sequence[int]) -> Box:
    ends = np.asarray([sheet.segments.ends(index) for index in group], dtype=float)
    xs, ys = ends[:, [0, 2]], ends[:, [1, 3]]
    return float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())


def symbol_sized(box: Box) -> bool:
    sides = sorted((box[2] - box[0], box[3] - box[1]))
    return sides[0] >= MIN_SIDE_PT and MIN_SYMBOL_PT <= sides[1] <= MAX_SYMBOL_PT


def _lines_in(sheet: Sheet, box: Box) -> list[int]:
    x0, y0, x1, y1 = box
    found = []
    for index in sorted(sheet_probe.index_of(sheet).near_box(x0, y0, x1, y1)):
        ax, ay, bx, by = sheet.segments.ends(index)
        if min(ax, bx) >= x0 and max(ax, bx) <= x1 and min(ay, by) >= y0 and max(ay, by) <= y1 and _drawn(sheet, index):
            found.append(index)
    return found


def symbol_at(sheet: Sheet, point: Point) -> Box | None:
    for half in WINDOWS_PT:
        found = _symbol_within(sheet, point, (point[0] - half, point[1] - half, point[0] + half, point[1] + half))
        if found is not None:
            return found
    return None


def _symbol_within(sheet: Sheet, point: Point, window: Box) -> Box | None:
    indices = _lines_in(sheet, window)
    if not indices:
        return None
    ends = np.asarray([sheet.segments.ends(index) for index in indices], dtype=float)
    from shapely import distance
    from shapely import linestrings
    from shapely import points

    gaps = distance(linestrings(ends.reshape(-1, 2, 2)), points(np.asarray([point])))
    if float(gaps.min()) > NEAR_POINT_PT:
        return None
    nearest = indices[int(np.argmin(gaps))]
    group = next(group for group in _groups(sheet, indices) if nearest in group)
    box = _box(sheet, group)
    return box if symbol_sized(box) and len(group) >= MIN_LINES else None


@dataclass(frozen=True)
class Grouped:
    boxes: tuple[Box, ...]
    unread: tuple[Box, ...] = ()


def _cores(area: Box, axis: int, lows: np.ndarray) -> list[tuple[float, float]]:
    ordered = np.sort(lows)
    edges = [area[axis], *(float(ordered[at]) for at in range(LINES_PER_TILE, len(ordered), LINES_PER_TILE))]
    edges.append(area[axis + 2] + 1.0)
    return [(start, end) for start, end in zip(edges, edges[1:], strict=False) if end > start]


def _tile(area: Box, axis: int, start: float, end: float) -> Box:
    return (start, area[1], min(end, area[2]), area[3]) if axis == 0 else (area[0], start, area[2], min(end, area[3]))


def groups_in(sheet: Sheet, area: Box) -> Grouped:
    deadline = time.monotonic() + READ_BUDGET_S
    indices = np.asarray(_lines_in(sheet, area), dtype=np.int64)
    ends = np.frombuffer(sheet.segments.coords, dtype=np.float64).reshape(-1, 4)[indices]
    axis = 0 if area[2] - area[0] >= area[3] - area[1] else 1
    lows = np.minimum(ends[:, axis], ends[:, axis + 2])
    highs = np.maximum(ends[:, axis], ends[:, axis + 2])
    found: list[Box] = []
    unread: list[Box] = []
    for start, end in _cores(area, axis, lows):
        if time.monotonic() > deadline:
            unread.append(_tile(area, axis, start, end))
            continue
        near = indices[(lows >= start - TILE_REACH_PT) & (highs <= end + TILE_REACH_PT)].tolist()
        found.extend(box for box in _symbols(sheet, near) if start <= box[axis] < end)
    return Grouped(tuple(found), tuple(unread))


def _symbols(sheet: Sheet, indices: Sequence[int]) -> list[Box]:
    groups = [group for group in _groups(sheet, indices) if len(group) >= MIN_LINES]
    return [box for box in (_box(sheet, group) for group in groups) if symbol_sized(box)]

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Sequence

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
MAX_LINES_IN_AREA = 60_000
WINDOWS_PT = (MAX_SYMBOL_PT, 40.0, 25.0, 15.0)


def _wall_weight(widths: np.ndarray, lengths: np.ndarray) -> float | None:
    long = lengths > MAX_SYMBOL_LINE_PT
    if not long.any():
        return None
    weights, at = np.unique(widths[long], return_inverse=True)
    return float(weights[np.argmax(np.bincount(at, weights=lengths[long]))])


def _thin(sheet: Sheet) -> float:
    kept = sheet.memo.get("symbol_weight")
    if kept is None:
        table = sheet.segments
        stroked = (np.frombuffer(table.flags, dtype=np.uint8) & 2) == 0
        widths = np.frombuffer(table.widths, dtype=np.float32)[stroked]
        ends = np.asarray([table.ends(index) for index in np.flatnonzero(stroked)], dtype=float).reshape(-1, 4)
        lengths = np.hypot(ends[:, 2] - ends[:, 0], ends[:, 3] - ends[:, 1])
        kept = float(np.median(widths)) if len(widths) else 0.0
        wall = _wall_weight(widths, lengths)
        lighter = widths[widths < wall - 1e-6] if wall is not None else widths[:0]
        if len(lighter):
            kept = min(kept, float(lighter.max()))
        sheet.memo["symbol_weight"] = kept
    return kept


def _drawn(sheet: Sheet, index: int) -> bool:
    table = sheet.segments
    x0, y0, x1, y1 = table.ends(index)
    length = math.hypot(x1 - x0, y1 - y0)
    return (
        sheet_probe.MERGE_PT < length <= MAX_SYMBOL_LINE_PT
        and not table.flags[index] & 2
        and table.widths[index] <= _thin(sheet) + 1e-6
        and not sheet_lines.faint(sheet, index)
    )


def _root(parent: dict[int, int], node: int) -> int:
    while parent[node] != node:
        parent[node] = parent[parent[node]]
        node = parent[node]
    return node


def _groups(sheet: Sheet, indices: Sequence[int]) -> list[list[int]]:
    if not indices:
        return []
    from shapely import linestrings

    table = sheet.segments
    lines = linestrings(np.asarray([table.ends(index) for index in indices], dtype=float).reshape(-1, 2, 2))
    tree = STRtree(lines)
    pairs = tree.query(lines, predicate="dwithin", distance=TOUCH_PT)
    parent = {number: number for number in range(len(indices))}
    for first, second in zip(pairs[0], pairs[1], strict=True):
        parent[_root(parent, int(first))] = _root(parent, int(second))
    grouped: dict[int, list[int]] = defaultdict(list)
    for number, index in enumerate(indices):
        grouped[_root(parent, number)].append(index)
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


def groups_in(sheet: Sheet, area: Box) -> list[Box]:
    indices = _lines_in(sheet, area)
    if len(indices) > MAX_LINES_IN_AREA:
        indices = indices[:MAX_LINES_IN_AREA]
    found = []
    for group in _groups(sheet, indices):
        box = _box(sheet, group)
        if len(group) >= MIN_LINES and symbol_sized(box):
            found.append(box)
    return found

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Sequence

import numpy as np
import shapely
from shapely.geometry import Polygon

from agent.drawings import sheet_lines
from agent.drawings import sheet_probe
from agent.drawings.sheet_types import Sheet

MIN_HATCH_LINES = 6
_HATCH_DEGREES = 3.0
_CROSS_SHARE = 0.8
_ON_EDGE_PT = 1.0


def _angle(ends: tuple[float, float, float, float]) -> float:
    return math.degrees(math.atan2(ends[3] - ends[1], ends[2] - ends[0])) % 180


def _lines_at(sheet: Sheet, face: Polygon) -> tuple[np.ndarray, np.ndarray]:
    near = sorted(
        index for index in sheet_probe.index_of(sheet).near_box(*face.bounds) if not sheet_lines.faint(sheet, index)
    )
    if not near:
        return np.empty((0, 4)), np.empty(0, dtype=bool)
    ends = np.asarray([sheet.segments.ends(index) for index in near], dtype=float)
    ends = ends[np.hypot(ends[:, 2] - ends[:, 0], ends[:, 3] - ends[:, 1]) > 2 * _ON_EDGE_PT]
    starts, stops = shapely.points(ends[:, :2]), shapely.points(ends[:, 2:])
    edge = face.boundary
    on_edge = (shapely.distance(edge, starts) <= _ON_EDGE_PT) & (shapely.distance(edge, stops) <= _ON_EDGE_PT)
    middle = shapely.contains_xy(face, (ends[:, 0] + ends[:, 2]) / 2, (ends[:, 1] + ends[:, 3]) / 2)
    beyond = ~shapely.intersects(face.buffer(_ON_EDGE_PT), starts) | ~shapely.intersects(
        face.buffer(_ON_EDGE_PT), stops
    )
    crossing = shapely.intersects(face.buffer(-_ON_EDGE_PT), shapely.linestrings(ends.reshape(-1, 2, 2))) & beyond
    spanning = on_edge & middle
    return ends[spanning | crossing], spanning[spanning | crossing]


def _direction(line: Sequence[float]) -> int:
    return round(_angle(tuple(line)) / _HATCH_DEGREES) % round(180 / _HATCH_DEGREES)


def _bounded_hatch(lines: np.ndarray, spanning: np.ndarray) -> bool:
    bins = Counter(_direction(line) for line in lines[spanning])
    if not bins:
        return False
    direction, count = bins.most_common(1)[0]
    passing = sum(1 for line in lines[~spanning] if _direction(line) == direction)
    return count >= MIN_HATCH_LINES and passing * 4 <= count


def _crossed(face: Polygon, lines: Sequence[tuple[float, float, float, float]]) -> bool:
    corners = list(face.minimum_rotated_rectangle.exterior.coords)
    diagonal = math.dist(corners[0], corners[2])
    long = [line for line in lines if math.dist(line[:2], line[2:]) >= _CROSS_SHARE * diagonal]
    return len({round(_angle(line) / 10) for line in long}) >= 2


def hatched(sheet: Sheet, face: Polygon) -> bool:
    lines, spanning = _lines_at(sheet, face)
    if spanning.sum() < 2:
        return False
    return _bounded_hatch(lines, spanning) or _crossed(face, [tuple(line) for line in lines[spanning]])

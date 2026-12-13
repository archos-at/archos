"""Partitions drawn as one heavy line from wall to wall, an arch or a glass screen: they bound rooms like a wall."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import shapely
from shapely.geometry import Polygon

from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import at_least
from agent.drawings.wall_types import same_pen

BAND_REACH_PT = 0.6  # a line ending this close to a wall band meets it
LINE_HALF_PT = 0.2
MIN_PARTITION_M = 0.5


def lone_partitions(work: Linework, walls: Sequence[Wall]) -> list[Polygon]:
    """Each run of heavy lines outside every wall band that meets two walls or one wall at two places."""
    if not walls or not len(work.every):
        return []
    bands = shapely.unary_union([wall.strip for wall in walls]).buffer(BAND_REACH_PT)
    lines = shapely.linestrings(work.every.reshape(-1, 2, 2))
    within = shapely.covered_by(lines, bands)
    pen = _wall_pen(work, lines, within)
    common = _wall_pen(work, lines, np.ones(len(lines), dtype=bool), share=0.5)
    if pen is None or common is None or same_pen(pen, common) or pen < common:
        return []  # walls drawn with the page's common pen: a heavy line says nothing
    heavy = np.asarray([not np.isinf(p) and at_least(float(p), pen) for p in work.pens]) & ~within
    if not heavy.any():
        return []
    runs = shapely.get_parts(shapely.unary_union(lines[heavy].tolist()).buffer(LINE_HALF_PT))
    return [run for run in runs if _meets_twice(run, bands) and run.length / 2 * work.metres >= MIN_PARTITION_M]


def _wall_pen(work: Linework, lines: np.ndarray, within: np.ndarray, share: float = 0.2) -> float | None:
    """The heaviest pen that draws a fair share of these lines: of the walls, their faces, not the windows inside."""
    lengths: dict[float, float] = {}
    for pen, line in zip(work.pens[within], lines[within], strict=True):
        if not np.isinf(pen):
            lengths[float(pen)] = lengths.get(float(pen), 0.0) + float(line.length)
    total = sum(lengths.values())
    drawn = [pen for pen, length in lengths.items() if length >= share * total]
    return max(drawn) if drawn else None


def _meets_twice(run: Polygon, bands: Polygon) -> bool:
    return len(shapely.get_parts(run.intersection(bands))) >= 2

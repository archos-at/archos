"""A wall clicked on a plan: its centre line from junction to junction, its thickness, and the openings in it."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from shapely.geometry import LineString
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from agent.drawings.sheet_types import Point
from agent.drawings.wall_types import DOORS
from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import MAX_OPENING
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import degrees_apart
from agent.drawings.wall_types import footprint
from agent.drawings.wall_types import on_one_line

NEAR_M = 0.3
SQUARE_DEGREES = 30.0
SAME_WIDTH_M = 0.02
ARC_STEP = math.radians(2)
SAME_DIRECTION = 0.999


@dataclass(frozen=True)
class WallLine:
    centre: tuple[Point, ...]  # two points for a straight wall, many along a curved one
    length_m: float  # along the centre line, to the centre lines of the walls it meets
    clear_m: float  # between the walls it meets, along the centre line
    thickness_m: float
    openings_m: tuple[float, ...]  # the width of each door and window in it
    radius_m: float | None  # of the centre line, for a curved wall
    pieces: tuple[Polygon, ...]


def wall_at(walls: Sequence[Wall], metres: float, point: Point) -> WallLine | None:
    solid = [wall for wall in walls if not wall.opening and wall.thickness_m > 0]
    if not solid:
        return None
    here = ShapelyPoint(point)
    best = min(solid, key=lambda wall: wall.strip.distance(here))
    if best.strip.distance(here) * metres > NEAR_M:
        return None
    return _curved(walls, best, metres) if best.curved else _straight(walls, solid, best, metres)


def _curved(walls: Sequence[Wall], best: Wall, metres: float) -> WallLine:
    _, cx, cy, radius = best.axis
    mine = [wall for wall in walls if on_one_line(wall, best)]
    lo, hi = best.along
    grown = True
    while grown:
        lo, hi, grown = _grown_by_overlaps(lo, hi, mine)
    run = [wall for wall in mine if lo - 1e-3 <= wall.along[0] and wall.along[1] <= hi + 1e-3]
    steps = max(2, int((hi - lo) / ARC_STEP) + 1)
    centre = tuple(
        ((cx + radius * math.cos(t)) / metres, (cy + radius * math.sin(t)) / metres) for t in np.linspace(lo, hi, steps)
    )
    length = round((hi - lo) * radius, 3)
    openings = tuple(round(wall.length_m, 3) for wall in run if wall.opening)
    return WallLine(centre, length, length, best.thickness_m, openings, radius, tuple(w.strip for w in run))


def _grown_by_overlaps(lo: float, hi: float, mine: list[Wall]) -> tuple[float, float, bool]:
    grown = False
    for wall in mine:
        a, b = wall.along
        if a <= hi + 1e-3 and b >= lo - 1e-3 and (a < lo or b > hi):
            lo, hi, grown = min(lo, a), max(hi, b), True
    return lo, hi, grown


def _straight(walls: Sequence[Wall], solid: list[Wall], best: Wall, metres: float) -> WallLine:
    u, n = np.array(best.u), np.array(best.n)
    mine = [wall for wall in walls if on_one_line(wall, best) and float(np.dot(wall.u, best.u)) > SAME_DIRECTION]
    others = [wall for wall in walls if wall not in mine]
    offset = float(np.array(best.strip.centroid.coords[0]) @ n)
    (lo, hi), gaps = _run(best, mine, others, offset, metres)
    eps = EPS / metres
    run = [wall for wall in mine if wall.along[0] >= lo - eps and wall.along[1] <= hi + eps]
    offset = float(np.mean([np.array(wall.strip.centroid.coords[0]) @ n for wall in run if not wall.opening]))
    ends = (
        _to_centre_line(best, (u, n, offset), lo, -1, [w for w in solid if w not in run], metres),
        _to_centre_line(best, (u, n, offset), hi, 1, [w for w in solid if w not in run], metres),
    )
    a, b = u * ends[0] + n * offset, u * ends[1] + n * offset
    widths = sorted(round(gap * metres, 3) for gap in gaps)
    widths += [
        round(w.length_m, 3)
        for w in run
        if w.opening and not any(abs(w.length_m - g * metres) < SAME_WIDTH_M for g in gaps)
    ]
    return WallLine(
        ((float(a[0]), float(a[1])), (float(b[0]), float(b[1]))),
        round((ends[1] - ends[0]) * metres, 3),
        round((hi - lo) * metres, 3),
        best.thickness_m,
        tuple(widths),
        None,
        tuple(wall.strip for wall in run),
    )


def _run(
    best: Wall, mine: list[Wall], others: list[Wall], offset: float, metres: float
) -> tuple[tuple[float, float], list[float]]:
    span = best.along
    gaps: list[float] = []
    grown = True
    while grown:
        span, joined, grown = _grown_across_shut_gaps(best, mine, others, (offset, metres), span)
        gaps += joined
    return span, gaps


def _grown_across_shut_gaps(
    best: Wall, mine: list[Wall], others: list[Wall], line: tuple[float, float], span: tuple[float, float]
) -> tuple[tuple[float, float], list[float], bool]:
    offset, metres = line
    eps = EPS / metres
    lo, hi = span
    gaps: list[float] = []
    grown = False
    for wall in sorted(mine, key=lambda w: w.along[0]):
        a, b = wall.along
        if a <= hi + eps and b >= lo - eps and (a < lo or b > hi):
            lo, hi, grown = min(lo, a), max(hi, b), True
        elif (
            not wall.opening
            and hi + eps < a <= hi + MAX_OPENING / metres
            and _shut(best, others, (hi, a), offset, metres)
        ):
            gaps.append(a - hi)
            hi, grown = max(hi, b), True
        elif (
            not wall.opening
            and lo - MAX_OPENING / metres <= b < lo - eps
            and _shut(best, others, (b, lo), offset, metres)
        ):
            gaps.append(lo - b)
            lo, grown = a, True
    return (lo, hi), gaps, grown


def _shut(best: Wall, others: list[Wall], span: tuple[float, float], offset: float, metres: float) -> bool:
    u, n = np.array(best.u), np.array(best.n)
    half = best.thickness_m / metres / 2
    a, b = span
    lane = footprint(
        [
            u * a + n * (offset - half / 2),
            u * b + n * (offset - half / 2),
            u * b + n * (offset + half / 2),
            u * a + n * (offset + half / 2),
        ]
    )
    around = lane.buffer(2 * half + EPS / metres)
    for wall in others:
        if not wall.strip.intersects(lane):
            continue
        across = not wall.curved and degrees_apart(wall.axis[0], best.axis[0]) > SQUARE_DEGREES
        if wall.opening or wall.role in DOORS or (across and wall.strip.within(around)):
            return True
    return False


def _to_centre_line(
    best: Wall, frame: tuple[np.ndarray, np.ndarray, float], end: float, sign: int, solid: list[Wall], metres: float
) -> float:
    u, n, offset = frame
    half = best.thickness_m / metres / 2
    cap = LineString([tuple(u * end + n * (offset - half)), tuple(u * end + n * (offset + half))]).buffer(EPS / metres)
    reach = end
    for wall in solid:
        if wall.curved or degrees_apart(wall.axis[0], best.axis[0]) <= SQUARE_DEGREES or not wall.strip.intersects(cap):
            continue
        normal = np.array(wall.n)
        denominator = float(u @ normal)
        if abs(denominator) < 1e-6:
            continue
        across = float(np.array(wall.strip.centroid.coords[0]) @ normal)
        s = (across - float((u * end + n * offset) @ normal)) / denominator
        if 0 <= sign * s <= wall.thickness_m / metres + EPS / metres and sign * (end + s - reach) > 0:
            reach = end + s
    return reach

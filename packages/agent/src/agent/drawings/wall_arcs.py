"""Curved walls: two arcs about one centre, a wall's thickness apart, drawn with one pen."""

from __future__ import annotations

import math

import numpy as np
from shapely.geometry import Polygon

from agent.drawings.wall_types import CURVED
from agent.drawings.wall_types import MAX_OPENING
from agent.drawings.wall_types import MAX_T
from agent.drawings.wall_types import MIN_OVERLAP
from agent.drawings.wall_types import MIN_T
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Role
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import lines_of
from agent.drawings.wall_types import same_pen

MAX_TURN_DEGREES = 25.0
MIN_TURN_DEGREES = 0.05
MAX_MISS = 0.005  # of the radius
MISS_SLACK_PT = 0.1
MIN_RADIUS_M = 0.3
MAX_RADIUS_M = 60.0
MIN_PIECES = 3
PIECE_RATIO = 2.0
SAME_CENTRE_M = 0.03
SAME_CENTRE_SHARE = 0.01
MIN_ARC_OPENING_M = 0.3
_JOINT = 20.0  # joints within 1/20 pt are one


Arc = tuple[float, float, float, float, float, float]  # centre x, y, radius, from and to angle, pen


def arc_walls(work: Linework) -> list[Wall]:
    found: list[Arc] = []
    for points, chain in _flattened_arcs(work.every):
        cx, cy, r, miss, a0, a1 = _fit(points)
        if not MIN_RADIUS_M <= r * work.metres <= MAX_RADIUS_M or miss > MAX_MISS * r + MISS_SLACK_PT:
            continue
        found.append((cx, cy, r, a0, a1, float(np.median([work.pens[i] for i in chain]))))
    pairs = [_between(first, second, work.metres) for k, first in enumerate(found) for second in found[k + 1 :]]
    return [wall for wall in pairs if wall is not None]


def _between(first: Arc, second: Arc, metres: float) -> Wall | None:
    cx, cy, r, a0, a1, pen = first
    dx, dy, big_r, b0, b1, pen2 = second
    if math.hypot(cx - dx, cy - dy) > max(SAME_CENTRE_M / metres, SAME_CENTRE_SHARE * max(r, big_r)):
        return None
    thickness = abs(big_r - r) * metres
    if not MIN_T <= thickness <= MAX_T or not same_pen(pen, pen2):
        return None
    turns_into_first_range = 2 * math.pi * round(((b0 + b1) / 2 - (a0 + a1) / 2) / (2 * math.pi))
    lo, hi = max(a0, b0 - turns_into_first_range), min(a1, b1 - turns_into_first_range)
    middle = (r + big_r) / 2
    if (hi - lo) * middle * metres < MIN_OVERLAP:
        return None
    strip = sector((cx + dx) / 2, (cy + dy) / 2, (min(r, big_r), max(r, big_r)), (lo, hi))
    if not strip.is_valid:
        strip = strip.buffer(0)
    axis = (CURVED, round(cx * metres, 1), round(cy * metres, 1), round(middle * metres, 2))
    return Wall(strip, thickness, (hi - lo) * middle * metres, axis, (lo, hi), (1.0, 0.0), (0.0, 1.0))


def arc_openings(walls: list[Wall], metres: float) -> list[Wall]:
    arcs = [wall for wall in walls if wall.curved and not wall.opening]
    return [opening for line in lines_of(arcs) for opening in _gaps_along_circle([arcs[k] for k in line], metres)]


def _gaps_along_circle(members: list[Wall], metres: float) -> list[Wall]:
    _, cx_m, cy_m, r_m = members[0].axis
    spans = sorted(((_in_one_turn(wall.along), wall) for wall in members), key=lambda span: span[0])
    first_start = spans[0][0][0]
    reach, reaching = -math.inf, spans[0][1]
    gaps = []
    for (start, end), wall in spans:
        if reach > -math.inf:
            gaps.append((reach, start, reaching))
        if end > reach:
            reach, reaching = end, wall
    gaps.append((reach, first_start + 2 * math.pi, reaching))
    out = []
    for lo, hi, a in gaps:
        gap = (hi - lo) * r_m
        if not MIN_ARC_OPENING_M <= gap <= MAX_OPENING:
            continue
        half = a.thickness_m / metres / 2
        radii = (r_m / metres - half, r_m / metres + half)
        in_a_frame = a.along[0] - _in_one_turn(a.along)[0]
        span = (lo + in_a_frame, hi + in_a_frame)
        strip = sector(cx_m / metres, cy_m / metres, radii, span)
        out.append(Wall(strip, a.thickness_m, gap, a.axis, span, a.u, a.n, Role.OPENING))
    return out


def _in_one_turn(along: tuple[float, float]) -> tuple[float, float]:
    start = along[0] % (2 * math.pi)
    return start, start + along[1] - along[0]


def sector(cx: float, cy: float, radii: tuple[float, float], angles: tuple[float, float]) -> Polygon:
    (r0, r1), (a0, a1) = radii, angles
    steps = max(2, int(math.degrees(a1 - a0) / 2) + 1)
    outer = [
        (cx + r1 * math.cos(a0 + (a1 - a0) * k / steps), cy + r1 * math.sin(a0 + (a1 - a0) * k / steps))
        for k in range(steps + 1)
    ]
    inner = [
        (cx + r0 * math.cos(a1 - (a1 - a0) * k / steps), cy + r0 * math.sin(a1 - (a1 - a0) * k / steps))
        for k in range(steps + 1)
    ]
    return Polygon(outer + inner)


def _fit(points: np.ndarray) -> tuple[float, float, float, float, float, float]:
    x, y = points[:, 0], points[:, 1]
    (cx, cy, c), *_ = np.linalg.lstsq(np.c_[2 * x, 2 * y, np.ones(len(x))], x * x + y * y, rcond=None)
    r = math.sqrt(max(c + cx * cx + cy * cy, 0.0))
    miss = float(np.abs(np.hypot(x - cx, y - cy) - r).max())
    angles = np.unwrap(np.arctan2(y - cy, x - cx))
    return float(cx), float(cy), r, miss, float(min(angles[0], angles[-1])), float(max(angles[0], angles[-1]))


def _flattened_arcs(ends: np.ndarray) -> list[tuple[np.ndarray, list[int]]]:
    arcs = []
    for points, segments in _paths(ends):
        if len(points) < MIN_PIECES + 1:
            continue
        arcs.extend(_runs_turning_one_way(np.asarray(points, dtype=float), segments))
    return arcs


def _runs_turning_one_way(path: np.ndarray, segments: list[int]) -> list[tuple[np.ndarray, list[int]]]:
    arcs = []
    start, previous = 0, None
    for k in range(1, len(path) - 1):
        turn = _steady_turn(path[k - 1], path[k], path[k + 1], previous)
        if turn is not None:
            previous = turn
            continue
        if k - start >= MIN_PIECES:
            arcs.append((path[start : k + 1], segments[start:k]))
        start, previous = k, None
    if len(path) - 1 - start >= MIN_PIECES:
        arcs.append((path[start:], segments[start:]))
    return arcs


def _steady_turn(a: np.ndarray, b: np.ndarray, c: np.ndarray, previous: float | None) -> float | None:
    u, v = b - a, c - b
    turn = math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], float(u @ v)))
    ratio = float(np.linalg.norm(u)) / max(float(np.linalg.norm(v)), 1e-9)
    steady = MIN_TURN_DEGREES <= abs(turn) <= MAX_TURN_DEGREES and 1 / PIECE_RATIO <= ratio <= PIECE_RATIO
    return turn if steady and (previous is None or turn * previous > 0) else None


def _paths(ends: np.ndarray) -> list[tuple[list[tuple[float, float]], list[int]]]:
    def key(x: float, y: float) -> tuple[int, int]:
        return round(x * _JOINT), round(y * _JOINT)

    at: dict[tuple[int, int], list[int]] = {}
    for i, (a, b, c, d) in enumerate(ends):
        if key(a, b) != key(c, d):
            at.setdefault(key(a, b), []).append(i)
            at.setdefault(key(c, d), []).append(i)
    used: set[int] = set()

    def walk(i: int, node: tuple[int, int]) -> list[tuple[int, tuple[float, float]]]:
        steps = []
        while True:
            joined = at.get(node, [])
            following = [j for j in joined if j != i]
            if len(joined) != 2 or len(following) != 1 or following[0] in used:
                return steps
            j = following[0]
            used.add(j)
            a, b, c, d = ends[j]
            node, point = (key(c, d), (c, d)) if key(a, b) == node else (key(a, b), (a, b))
            steps.append((j, (float(point[0]), float(point[1]))))
            i = j

    paths = []
    for i, (a, b, c, d) in enumerate(ends):
        if i in used or key(a, b) == key(c, d):
            continue
        used.add(i)
        ahead, behind = walk(i, key(c, d)), walk(i, key(a, b))
        points = [p for _, p in reversed(behind)] + [(float(a), float(b)), (float(c), float(d))] + [p for _, p in ahead]
        paths.append((points, [j for j, _ in reversed(behind)] + [i] + [j for j, _ in ahead]))
    return paths

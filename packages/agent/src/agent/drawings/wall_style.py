"""A plan's house style: where it hatches its cut walls, an empty box is equipment, a duct or a cabinet, not a wall."""

from __future__ import annotations

import math

import numpy as np
import shapely
from shapely.geometry import LineString
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.wall_bands import Band
from agent.drawings.wall_bands import hatch_count
from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import degrees_apart
from agent.drawings.wall_types import footprint
from agent.drawings.wall_types import same_pen

HATCHED_PLAN = 0.7
LONG_WALL_M = 1.0
THICK_WALL_M = 0.15
MIN_DRAWING_M = 3.0
BOXY = 3.0
GLUED = 0.5
DOOR_GAP_M = 1.3
SPAN_REACH_M = 12.0
ON_FACE_PT = 0.5
FACE_DEGREES = 1.0


def styled(kept: list[Band], work: Linework) -> list[Wall]:
    walls = [band.wall for band in kept]
    hatched = [
        hatch_count(work, band.wall.strip, band.pen, band.wall.axis[0] % 180) >= max(2, 1.5 * band.wall.length_m)
        for band in kept
    ]
    region = _hatched_drawings(walls, hatched, work.metres)
    if region is None:
        return walls
    faces = shapely.unary_union([wall.strip for wall, cut in zip(walls, hatched, strict=True) if cut])
    faces = faces.buffer(EPS / work.metres)
    partitions = _spanning_partitions(walls, hatched, [band.pen for band in kept], work)
    out = []
    for index, (wall, cut) in enumerate(zip(walls, hatched, strict=True)):
        if cut or index in partitions or not region.contains(wall.strip.centroid):
            out.append(wall)
            continue
        boxy = wall.length_m < BOXY * wall.thickness_m
        glued = wall.strip.boundary.intersection(faces).length >= GLUED * (wall.length_m / work.metres)
        if not boxy and not glued:
            out.append(wall)  # an empty band standing free and running long: a partition drawn without hatch
    return out


def _hatched_drawings(walls: list[Wall], hatched: list[bool], metres: float) -> Polygon | None:
    hulls = []
    for members in _connected(walls, metres):
        long = [k for k in members if walls[k].length_m >= LONG_WALL_M and walls[k].thickness_m >= THICK_WALL_M]
        total = sum(walls[k].length_m for k in long)
        if total < MIN_DRAWING_M:
            continue
        if sum(walls[k].length_m for k in long if hatched[k]) / total >= HATCHED_PLAN:
            hulls.append(shapely.unary_union([walls[k].strip for k in members]).convex_hull)
    return shapely.unary_union(hulls) if hulls else None


def _connected(walls: list[Wall], metres: float) -> list[list[int]]:
    grown = [wall.strip.buffer(EPS / metres) for wall in walls]
    tree = STRtree(grown)
    parent = list(range(len(walls)))

    def root(k: int) -> int:
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    for k, strip in enumerate(grown):
        for other in tree.query(strip, predicate="intersects"):
            parent[root(int(other))] = root(k)
    groups: dict[int, list[int]] = {}
    for k in range(len(walls)):
        groups.setdefault(root(k), []).append(k)
    return list(groups.values())


def _spanning_partitions(walls: list[Wall], hatched: list[bool], pens: list[float], work: Linework) -> set[int]:
    loose = [k for k, cut in enumerate(hatched) if not cut and not walls[k].curved]
    firm = [k for k, cut in enumerate(hatched) if cut]
    if not loose or not firm:
        return set()
    firm_tree = STRtree([walls[k].strip for k in firm])
    loose_tree = STRtree([walls[k].strip.buffer(EPS / work.metres) for k in loose])
    out: set[int] = set()
    for k in loose:
        used = _spans_both_ways(k, walls, (loose, loose_tree), (firm, firm_tree), pens[k], work)
        if used is not None:
            out |= {k, *used}
    return out


def _spans_both_ways(
    k: int,
    walls: list[Wall],
    loose: tuple[list[int], STRtree],
    firm: tuple[list[int], STRtree],
    pen: float,
    work: Linework,
) -> set[int] | None:
    wall = walls[k]
    u, n = np.array(wall.u), np.array(wall.n)
    corners = np.array(wall.strip.exterior.coords)[:4]
    lo, hi = float((corners @ u).min()), float((corners @ u).max())
    n0, n1 = float((corners @ n).min()), float((corners @ n).max())
    grow = EPS / work.metres
    used: set[int] = set()
    for sign in (1, -1):
        start = hi if sign > 0 else lo
        far = start + sign * SPAN_REACH_M / work.metres
        lane = footprint(
            [
                u * start + n * (n0 + grow),
                u * far + n * (n0 + grow),
                u * far + n * (n1 - grow),
                u * start + n * (n1 - grow),
            ]
        )
        hits = [firm[0][int(f)] for f in firm[1].query(lane, predicate="intersects")]
        if not hits:
            return None
        distance = max(min(_reach(walls[f].strip, lane, u, start, sign, far) for f in hits), 0.0)
        if distance <= grow:
            continue  # the band itself meets the wall
        frames = [(u, n, face, start, sign, distance) for face in (n0, n1)]
        if not all(_face_runs_to_the_wall(k, walls, loose, hits, frame, pen, work, used) for frame in frames):
            return None
    return used


def _reach(strip: Polygon, lane: Polygon, u: np.ndarray, start: float, sign: int, far: float) -> float:
    piece = strip.intersection(lane)
    if piece.geom_type != "Polygon":
        return abs(far - start)
    return min(sign * (float(np.dot(point, u)) - start) for point in np.array(piece.exterior.coords))


def _face_runs_to_the_wall(
    k: int,
    walls: list[Wall],
    loose: tuple[list[int], STRtree],
    hits: list[int],
    frame: tuple[np.ndarray, np.ndarray, float, float, int, float],
    pen: float,
    work: Linework,
    used: set[int],
) -> bool:
    u, n, face, start, sign, distance = frame
    grow = EPS / work.metres
    angle = math.degrees(math.atan2(u[1], u[0])) % 180
    probe = LineString([tuple(u * start + n * face), tuple(u * (start + sign * distance) + n * face)])
    spans = []
    for index in work.tree.query(probe.buffer(ON_FACE_PT)):
        index = int(index)
        row = work.every[index]
        if degrees_apart(work.angles[index], angle) > FACE_DEGREES or not same_pen(work.pens[index], pen):
            continue
        if abs(row[:2] @ n - face) > ON_FACE_PT or abs(row[2:] @ n - face) > ON_FACE_PT:
            continue
        if any(work.lines[index].intersection(walls[f].strip.buffer(-grow)).length > 0 for f in hits):
            continue  # runs on through the wall: an axis line
        spans.append(sorted((sign * (row[:2] @ u - start), sign * (row[2:] @ u - start))))
    for found in loose[1].query(probe, predicate="intersects"):
        other = loose[0][int(found)]
        if other != k:
            used.add(other)
            along = np.array(walls[other].strip.exterior.coords) @ u
            spans.append(sorted((sign * (along.min() - start), sign * (along.max() - start))))
    return _one_break_at_most(spans, distance, grow, DOOR_GAP_M / work.metres)


def _one_break_at_most(spans: list[list[float]], distance: float, grow: float, door: float) -> bool:
    clipped = sorted((max(a, 0.0), min(b, distance)) for a, b in spans if b > 0 and a < distance)
    gaps, reached = [], 0.0
    for a, b in clipped:
        if a > reached + grow:
            gaps.append(a - reached)
        reached = max(reached, b)
    if distance - reached > grow:
        return False  # the face stops short of the wall
    return len(gaps) <= 1 and sum(gaps) <= door

"""Doors with their leaf drawn: the evidence that a small room behind them opens off the room in front."""

from __future__ import annotations

from dataclasses import replace

import numpy as np
import shapely
from shapely.geometry import LineString
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Role
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import footprint
from agent.drawings.wall_types import union_length

MIN_LEAF_M = 0.5
MAX_LEAF_M = 2.5
LEAF_COVER = 0.6
WALL_ACROSS = 0.8
HINGE_M = 0.1
LEAF_REACH = (0.7, 1.25)
ALONG_COS = 0.996
ACROSS_COS = 0.09
MIN_LEAF_LINE_M = 0.1
PANEL_M = (0.5, 1.3)
PANEL_THICKNESS_M = (0.01, 0.07)
PANEL_PARTNER_M = 0.08
PANEL_SQUARE = 0.035
PANEL_SHARED = 0.8
PANEL_REACH_M = 0.15
MIN_PANEL_BAND_M = 0.02


def leaf_doors(work: Linework, walls: list[Wall]) -> list[Wall]:
    if not walls:
        return []
    strips = [wall.strip for wall in walls]
    tree = STRtree(strips)
    out = []
    for k, wall in enumerate(walls):
        if wall.opening or wall.thickness_m <= 0 or wall.curved:
            continue
        out.extend(_leaves_off_free_ends(work, k, wall, strips, tree))
    return out


def _leaves_off_free_ends(work: Linework, k: int, wall: Wall, strips: list[Polygon], tree: STRtree) -> list[Wall]:
    corners = np.asarray(wall.strip.exterior.coords[:4])
    run = corners[1] - corners[0]
    if np.linalg.norm(run) == 0:
        return []
    ahead = run / np.linalg.norm(run)
    reach = 2 * EPS / work.metres
    out = []
    for (e0, e1), outward in (((corners[1], corners[2]), ahead), ((corners[0], corners[3]), -ahead)):
        end = LineString([e0, e1]).buffer(reach)
        if any(j != k and strips[j].intersects(end) for j in tree.query(end)):
            continue  # this end meets another wall
        gap = _gap_ahead(e0, e1, outward, k, strips, tree, work.metres)
        if gap is None or not _leaf_in(work, (e0, e1, outward), gap):
            continue
        shape = footprint([e0, e1, e1 + outward * gap, e0 + outward * gap])
        out.append(Wall(shape, wall.thickness_m, gap * work.metres, wall.axis, (0.0, 0.0), wall.u, wall.n, Role.LEAF))
    return out


def _gap_ahead(
    e0: np.ndarray, e1: np.ndarray, outward: np.ndarray, k: int, strips: list[Polygon], tree: STRtree, metres: float
) -> float | None:
    far = MAX_LEAF_M / metres
    band = footprint([e0, e1, e1 + outward * far, e0 + outward * far])
    width = np.linalg.norm(e1 - e0)
    hit = None
    for j in tree.query(band):
        if j == k:
            continue
        piece = strips[j].intersection(band)
        if piece.is_empty or piece.area < 1e-9:
            continue
        points = shapely.get_coordinates(piece)
        across = (points - e0) @ ((e1 - e0) / max(width, 1e-9))
        if across.max() - across.min() < WALL_ACROSS * width:
            continue  # it grazes a corner of the band, it does not close it
        distance = float(((points - e0) @ outward).min())
        hit = distance if hit is None else min(hit, distance)
    return hit if hit is not None and MIN_LEAF_M / metres <= hit <= far else None


def _leaf_in(
    work: Linework, end: tuple[np.ndarray, np.ndarray, np.ndarray], gap: float, *, shut_along: bool = True
) -> bool:
    e0, e1, outward = end
    zone = footprint([e0, e1, e1 + outward * gap, e0 + outward * gap]).buffer(0.05 / work.metres)
    corners = [e0, e1, e0 + outward * gap, e1 + outward * gap]
    along = []
    for index in work.tree.query(zone):
        line = work.lines[int(index)]
        if line.length * work.metres < MIN_LEAF_LINE_M:
            continue
        run = np.asarray(line.coords[1]) - np.asarray(line.coords[0])
        cos = abs(float(run / np.linalg.norm(run) @ outward))
        if shut_along and cos >= ALONG_COS and zone.contains(line):
            along.append(tuple(sorted(float((np.asarray(p) - e0) @ outward) for p in line.coords)))
        elif cos <= ACROSS_COS and _leaf_drawn_open(line, corners, gap, work.metres):
            return True
    return union_length(along) >= LEAF_COVER * gap


def _leaf_drawn_open(line: LineString, corners: list[np.ndarray], gap: float, metres: float) -> bool:
    ends = [np.asarray(p) for p in line.coords]
    hinged = any(min(np.linalg.norm(p - q) for q in corners) <= HINGE_M / metres for p in ends)
    return hinged and LEAF_REACH[0] * gap <= line.length <= LEAF_REACH[1] * gap


def as_leaves(work: Linework, walls: list[Wall]) -> list[Wall]:
    out = []
    for wall in walls:
        if wall.role is not Role.OPENING or wall.curved or not MIN_LEAF_M <= wall.length_m <= MAX_LEAF_M:
            out.append(wall)
            continue
        u, n = np.array(wall.u), np.array(wall.n)
        corners = np.asarray(wall.strip.exterior.coords[:4])
        along, across = corners @ u, corners @ n
        e0, e1 = u * along.min() + n * across.min(), u * along.min() + n * across.max()
        gap = float(along.max() - along.min())
        leaf = _leaf_in(work, (e0, e1, u), gap, shut_along=False)
        out.append(replace(wall, role=Role.LEAF) if leaf else wall)
    return out


def panels(work: Linework, walls: list[Wall]) -> list[Wall]:
    solid = [wall.strip for wall in walls if not wall.opening]
    if not solid:
        return []
    union = shapely.unary_union(solid)
    out: list[Wall] = []
    for i, line in enumerate(work.lines):
        if not PANEL_M[0] <= line.length * work.metres <= PANEL_M[1]:
            continue
        a, b = np.asarray(line.coords[0]), np.asarray(line.coords[1])
        u = (b - a) / np.linalg.norm(b - a)
        normal = np.array([-u[1], u[0]])
        partner = _partner(work, i, (a, b, u, normal))
        if partner is None:
            continue
        ends = _frame_ends(a, b, u, union, PANEL_REACH_M / work.metres)
        if ends is None:
            continue
        s0, s1 = a - u * ends[0], b + u * ends[1]
        half = max(partner, MIN_PANEL_BAND_M) / work.metres / 2 + EPS / work.metres
        shape = LineString([s0, s1]).buffer(half, cap_style="flat")
        if union.contains(shape.centroid) or any(seen.strip.buffer(1e-6).contains(shape.centroid) for seen in out):
            continue
        length = LineString([s0, s1]).length * work.metres
        out.append(Wall(shape, partner, length, (0.0, 0.0, 0.0), (0.0, 0.0), _pair(u), _pair(normal), Role.PANEL))
    return out


def _partner(work: Linework, i: int, frame: tuple[np.ndarray, ...]) -> float | None:
    a, b, u, normal = frame
    length = np.linalg.norm(b - a)
    near = work.tree.query(work.lines[i].buffer(PANEL_PARTNER_M / work.metres))
    near = near[near != i]
    starts, runs = work.every[near, :2], work.every[near, 2:] - work.every[near, :2]
    lengths = np.linalg.norm(runs, axis=1)
    offsets = np.abs(np.vecdot(starts - a, normal)) * work.metres
    first, last = np.vecdot(starts - a, u), np.vecdot(work.every[near, 2:] - a, u)
    shared = np.minimum(np.maximum(first, last), length) - np.maximum(np.minimum(first, last), 0)
    partners = offsets[
        (lengths > 0)
        & (np.abs(np.vecdot(runs, normal)) <= PANEL_SQUARE * lengths)
        & (offsets >= PANEL_THICKNESS_M[0])
        & (offsets <= PANEL_THICKNESS_M[1])
        & (shared >= PANEL_SHARED * length)
    ]
    return float(partners[0]) if len(partners) else None


def _frame_ends(
    a: np.ndarray, b: np.ndarray, u: np.ndarray, union: shapely.Geometry, reach: float
) -> tuple[float, float] | None:
    ends = []
    for point, direction in ((a, -u), (b, u)):
        hit = LineString([point, point + direction * reach]).intersection(union)
        if hit.is_empty:
            return None
        ends.append(min(float((q - point) @ direction) for q in shapely.get_coordinates(hit)))
    return ends[0], ends[1]


def _pair(vector: np.ndarray) -> tuple[float, float]:
    return float(vector[0]), float(vector[1])

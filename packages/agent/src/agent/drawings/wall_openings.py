"""Doors and windows: the gaps between walls that a room's outline closes, and what each one is drawn as."""

from __future__ import annotations

import math
from dataclasses import replace

import numpy as np
import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import MAX_OPENING
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Role
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import degrees_apart
from agent.drawings.wall_types import footprint
from agent.drawings.wall_types import lines_of

MIN_OPENING_M = 0.3
CROSSING_DEGREES = 45.0
CROSSED = 0.8
DASHED_RUN = 0.5
DASHED_SPREAD = 1.2
BRIDGE_REACH_M = 0.05
MIN_BRIDGE_M = 0.05
MAX_BRIDGE_M = 2.5
WINDOW_ALIGN = 0.996
WINDOW_COVER = 0.7
WINDOW_INSET = 0.1
CAPS_SHARE = 0.5


def openings(walls: list[Wall], metres: float, dashed: np.ndarray) -> list[Wall]:
    lines = ([walls[k] for k in line] for line in lines_of(walls))
    groups = [members for members in lines if _a_wall_line(members)]
    tree = STRtree([wall.strip for wall in walls])
    out = []
    for members in groups:
        members.sort(key=lambda wall: wall.along[0])
        pairs = zip(members, members[1:], strict=False)
        found = [_opening_between(a, b, (walls, tree), dashed, metres) for a, b in pairs]
        out.extend(opening for opening in found if opening is not None)
    return out


def _a_wall_line(members: list[Wall]) -> bool:
    """A wall's line holds a piece longer than it is thick; caps and wall ends seen across a corridor are no wall's."""
    return not members[0].curved and any(wall.length_m >= wall.thickness_m for wall in members)


def _opening_between(
    a: Wall, b: Wall, solid: tuple[list[Wall], STRtree], dashed: np.ndarray, metres: float
) -> Wall | None:
    walls, tree = solid
    gap = (b.along[0] - a.along[1]) * metres
    if not MIN_OPENING_M <= gap <= MAX_OPENING:
        return None
    u, n = np.array(a.u), np.array(a.n)
    across = np.asarray(a.strip.exterior.coords[:4]) @ n
    lo, hi = a.along[1], b.along[0]
    shape = footprint(
        [
            u * lo + n * across.min(),
            u * hi + n * across.min(),
            u * hi + n * across.max(),
            u * lo + n * across.max(),
        ]
    )
    thickness = float(across.max() - across.min())
    if _dashed_wider(shape, (u, n), thickness, gap, dashed, metres):
        return None
    if _crossed(shape, (u, n), thickness, walls, tree, metres):
        return None
    return Wall(shape, a.thickness_m, gap, a.axis, (lo, hi), a.u, a.n, Role.OPENING)


def _dashed_wider(
    shape: Polygon,
    frame: tuple[np.ndarray, np.ndarray],
    thickness: float,
    gap: float,
    dashed: np.ndarray,
    metres: float,
) -> bool:
    if not len(dashed):
        return False
    u, n = frame
    along = np.abs(dashed[:, 2:] - dashed[:, :2]) @ np.abs(u)
    span = np.hypot(dashed[:, 2] - dashed[:, 0], dashed[:, 3] - dashed[:, 1])
    middles = (dashed[:, :2] + dashed[:, 2:]) / 2
    inside = shape.buffer(0.02 / metres).contains(shapely.points(middles)) & (along >= 0.95 * span)
    if not inside.any() or float(span[inside].sum()) * metres < DASHED_RUN * gap:
        return False
    offsets = np.concatenate([dashed[inside, :2] @ n, dashed[inside, 2:] @ n])
    return float(offsets.max() - offsets.min()) > DASHED_SPREAD * thickness + 0.02 / metres


def _crossed(
    shape: Polygon,
    frame: tuple[np.ndarray, np.ndarray],
    thickness: float,
    walls: list[Wall],
    tree: STRtree,
    metres: float,
) -> bool:
    u, n = frame
    angle = math.degrees(math.atan2(u[1], u[0])) % 180
    for index in tree.query(shape):
        other = walls[int(index)]
        if degrees_apart(math.degrees(math.atan2(other.u[1], other.u[0])) % 180, angle) <= CROSSING_DEGREES:
            continue
        piece = other.strip.intersection(shape)
        if piece.is_empty or piece.area < 0.5 * thickness * (0.02 / metres):
            continue
        reach = shapely.get_coordinates(piece) @ n
        if reach.max() - reach.min() >= CROSSED * thickness:
            return True
    return False


def bridges(work: Linework, walls: list[Wall]) -> list[Wall]:
    if not walls:
        return []
    metres = work.metres
    union = shapely.unary_union([wall.strip for wall in walls])
    near = union.buffer(BRIDGE_REACH_M / metres)
    out = []
    for line in work.lines:
        if not MIN_BRIDGE_M / metres <= line.length <= MAX_BRIDGE_M / metres:
            continue
        start, end = line.coords
        if not (near.contains(ShapelyPoint(start)) and near.contains(ShapelyPoint(end))):
            continue
        if union.contains(line.interpolate(0.5, normalized=True)) or line.difference(near).length < 0.05 / metres:
            continue  # inside a wall, or running along one: not across a gap
        shape = line.buffer(EPS / metres, cap_style="flat")
        flat = (0.0, 0.0, 0.0)
        out.append(Wall(shape, 0.0, line.length * metres, flat, (0.0, 0.0), (1.0, 0.0), (0.0, 1.0), Role.BRIDGE))
    return out


def as_windows(work: Linework, walls: list[Wall]) -> list[Wall]:
    out = []
    for wall in walls:
        out.append(replace(wall, role=Role.WINDOW) if wall.role is Role.OPENING and _glazed(work, wall) else wall)
    return out


def _glazed(work: Linework, wall: Wall) -> bool:
    if wall.thickness_m <= 0 or wall.curved:
        return False
    u = np.asarray(wall.u, dtype=float)
    inner = wall.strip.buffer(-WINDOW_INSET * wall.thickness_m / work.metres)
    if inner.is_empty:
        return False
    gap = wall.length_m / work.metres
    rows = set()
    for index in work.tree.query(inner):
        line = work.lines[int(index)]
        run = np.asarray(line.coords[1]) - np.asarray(line.coords[0])
        if np.linalg.norm(run) == 0 or abs(float(run @ u)) / np.linalg.norm(run) < WINDOW_ALIGN:
            continue
        if line.intersection(inner).length >= WINDOW_COVER * gap:
            rows.add(round(float(np.asarray(line.coords[0]) @ np.array([-u[1], u[0]])) * work.metres, 2))
    return len(rows) >= 2


def as_caps(walls: list[Wall]) -> list[Wall]:
    return [
        replace(wall, role=Role.CAPS)
        if wall.role is Role.WALL
        and not wall.curved
        and wall.length_m < CAPS_SHARE * wall.thickness_m
        and wall.thickness_m <= MAX_OPENING
        else wall
        for wall in walls
    ]

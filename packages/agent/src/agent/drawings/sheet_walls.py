"""The walls of a plan as objects: what bounds a room, what a click on a wall names, and the doors between rooms."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.exploded_dashes import all_ends
from agent.drawings.exploded_dashes import exploded
from agent.drawings.extension_lines import extension_lines
from agent.drawings.sheet_lines import barriers
from agent.drawings.sheet_lines import weight_of
from agent.drawings.sheet_probe import index_of
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.wall_arcs import arc_openings
from agent.drawings.wall_arcs import arc_walls
from agent.drawings.wall_bands import bands
from agent.drawings.wall_doors import as_leaves
from agent.drawings.wall_doors import leaf_doors
from agent.drawings.wall_doors import panels
from agent.drawings.wall_openings import as_caps
from agent.drawings.wall_openings import as_windows
from agent.drawings.wall_openings import bridges
from agent.drawings.wall_openings import openings
from agent.drawings.wall_partitions import lone_partitions
from agent.drawings.wall_rooms import cells
from agent.drawings.wall_style import styled
from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import MAX_OPENING
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import lines_of

WHOLE_PAGE_SEGMENTS = 40_000
WINDOW_HALF_M = 30.0
WINDOW_STEP_M = 10.0
MIN_NETWORK_M = 3.0
MAX_COLUMN_M = 0.8
COLUMN_SQUARE = 1.5
COLUMN_IN_LINE = 1.5

Box = tuple[float, float, float, float]


@dataclass(frozen=True)
class WallPlan:
    walls: tuple[Wall, ...]
    cells: tuple[Polygon, ...]  # the holes the walls leave: rooms, each door shut
    metres: float
    box: Box | None  # the part of the page read; None when it is the whole page


def read_walls(sheet: Sheet, metres: float, point: Point) -> WallPlan:
    box = _window(sheet, metres, point)
    key = f"walls {metres!r} {box!r}"
    kept = sheet.memo.get(key)
    if kept is None:
        walls, partitions = _walls(sheet, metres, box)
        kept = sheet.memo[key] = WallPlan(tuple(walls), tuple(cells(walls, metres, partitions)), metres, box)
    return kept


def _window(sheet: Sheet, metres: float, point: Point) -> Box | None:
    if len(sheet.segments) <= WHOLE_PAGE_SEGMENTS:
        return None
    step, half = WINDOW_STEP_M / metres, WINDOW_HALF_M / metres
    cx, cy = round(point[0] / step) * step, round(point[1] / step) * step
    return cx - half, cy - half, cx + half, cy + half


def linework(sheet: Sheet, metres: float, box: Box | None) -> Linework:
    gone = exploded(sheet) | extension_lines(sheet)
    near = range(len(sheet.segments)) if box is None else sorted(index_of(sheet).near_box(*box))
    kept = [index for index in barriers(sheet, near) if index not in gone]
    ends = all_ends(sheet)[kept] if kept else np.zeros((0, 4))
    pens = np.asarray([weight_of(sheet, index) for index in kept], dtype=float)
    return Linework(ends.reshape(-1, 4), pens, metres)


def _walls(sheet: Sheet, metres: float, box: Box | None) -> tuple[list[Wall], list[Polygon]]:
    work = linework(sheet, metres, box)
    if not len(work.every):
        return [], []
    walls = networked(styled(bands(work), work) + arc_walls(work), metres)
    gone = sorted(exploded(sheet))
    dashed = all_ends(sheet)[gone] if gone else np.zeros((0, 4))
    walls = walls + openings(walls, metres, dashed) + arc_openings(walls, metres)
    walls = walls + bridges(work, walls)
    shut = leaf_doors(work, walls) + panels(work, walls)
    return as_caps(as_leaves(work, as_windows(work, walls))) + shut, lone_partitions(work, walls)


def networked(walls: list[Wall], metres: float) -> list[Wall]:
    if not walls:
        return walls
    parent = list(range(len(walls)))

    def root(k: int) -> int:
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    grown = [wall.strip.buffer(EPS / metres) for wall in walls]
    tree = STRtree(grown)
    for k, strip in enumerate(grown):
        for other in tree.query(strip, predicate="intersects"):
            parent[root(int(other))] = root(k)
    for a, b in _pieces_of_one_line(walls, metres):
        parent[root(b)] = root(a)
    groups: dict[int, list[int]] = {}
    for k in range(len(walls)):
        groups.setdefault(root(k), []).append(k)
    kept = []
    for members in groups.values():
        total = sum(walls[k].length_m for k in members)
        if total >= MIN_NETWORK_M or _small_and_square(walls, members, metres):
            kept.extend(walls[k] for k in members)
    return kept


def _small_and_square(walls: list[Wall], members: list[int], metres: float) -> bool:
    shape = shapely.unary_union([walls[k].strip for k in members]).minimum_rotated_rectangle
    corners = list(shape.exterior.coords)
    short, long = sorted((math.dist(corners[0], corners[1]), math.dist(corners[1], corners[2])))
    return long * metres <= MAX_COLUMN_M and long <= COLUMN_SQUARE * short


def _pieces_of_one_line(walls: list[Wall], metres: float) -> list[tuple[int, int]]:
    lines = [line for line in lines_of(walls) if not walls[line[0]].curved]
    return [pair for members in lines for pair in _neighbours_within_an_opening(walls, members, metres)]


def _neighbours_within_an_opening(walls: list[Wall], members: list[int], metres: float) -> list[tuple[int, int]]:
    members.sort(key=lambda k: walls[k].along[0])
    pairs = []
    for a, b in zip(members, members[1:], strict=False):
        if (walls[b].along[0] - walls[a].along[1]) * metres > MAX_OPENING:
            continue
        slender = min(walls[k].length_m / max(walls[k].thickness_m, 1e-6) for k in (a, b))
        if slender >= COLUMN_IN_LINE:
            pairs.append((a, b))  # a column standing in line with a wall is not part of it
    return pairs

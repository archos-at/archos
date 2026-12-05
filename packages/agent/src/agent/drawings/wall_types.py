"""A wall read from a plan's lines: two parallel face lines a wall's thickness apart, or two arcs about one centre."""

from __future__ import annotations

import bisect
import math
from collections.abc import Iterable
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from functools import cached_property

import numpy as np
from shapely.geometry import LineString
from shapely.geometry import Polygon
from shapely.strtree import STRtree

MIN_T = 0.06
MAX_T = 0.9
MAX_FILLED_T = 2.0
MAX_OPENING = 3.5
EPS = 0.01
MIN_OVERLAP = 0.1
PEN_TOLERANCE = 0.2
PEN_SLACK = 0.05
LINE_DEGREES = 0.25
LINE_M = 0.015
CENTRE_STEP_M = 0.1


class Role(StrEnum):
    WALL = "wall"
    CAPS = "caps"  # two end caps facing each other across a doorway: a wall, and a door between two rooms
    OPENING = "opening"  # a gap between two pieces of one wall, closed along the wall's line
    WINDOW = "window"  # an opening with glass or a sill drawn along it: no way between rooms
    LEAF = "leaf"  # a gap with a door leaf in it, open or shut
    PANEL = "panel"  # a door leaf drawn shut, from frame to frame
    BRIDGE = "bridge"  # a single line from wall to wall across a gap


DOORS = frozenset({Role.CAPS, Role.LEAF, Role.PANEL, Role.BRIDGE})
WAYS = frozenset({Role.CAPS, Role.OPENING, Role.LEAF, Role.PANEL, Role.BRIDGE})
SOLID = frozenset({Role.WALL, Role.CAPS})

Axis = tuple[float, ...]
CURVED = -1.0


@dataclass(frozen=True, eq=False)
class Wall:
    strip: Polygon
    thickness_m: float
    length_m: float
    # straight: (angle, centre line offset, thickness); curved: (CURVED, centre x, centre y, radius); all in metres
    axis: Axis
    along: tuple[float, float]  # straight: points along u; curved: radians about the centre
    u: tuple[float, float]
    n: tuple[float, float]
    role: Role = Role.WALL

    @property
    def curved(self) -> bool:
        return self.axis[0] == CURVED

    @property
    def opening(self) -> bool:
        return self.role not in SOLID


def same_pen(first: float, second: float) -> bool:
    if math.isinf(first) or math.isinf(second):
        return math.isinf(first) and math.isinf(second)
    return abs(first - second) <= PEN_SLACK + PEN_TOLERANCE * max(first, second)


def at_least(pen: float, floor: float) -> bool:
    return math.isinf(pen) or pen >= floor - (PEN_SLACK + PEN_TOLERANCE * floor if not math.isinf(floor) else 0)


def union_length(spans: Iterable[tuple[float, float]]) -> float:
    total, end = 0.0, -math.inf
    for start, stop in sorted(spans):
        start = max(start, end)
        if stop > start:
            total += stop - start
        end = max(end, stop)
    return total


def unit(vector: np.ndarray) -> np.ndarray:
    return vector / max(float(np.linalg.norm(vector)), 1e-12)


def degrees_apart(first: float, second: float) -> float:
    apart = abs(first - second) % 180
    return min(apart, 180 - apart)


def on_one_line(first: Wall, second: Wall) -> bool:
    if first.curved or second.curved:
        if not (first.curved and second.curved):
            return False
        (_, ax, ay, ar), (_, bx, by, br) = first.axis, second.axis
        return max(abs(ax - bx), abs(ay - by)) <= CENTRE_STEP_M + LINE_M and abs(ar - br) <= LINE_M
    (a_angle, a_centre, a_thick), (b_angle, b_centre, b_thick) = first.axis, second.axis
    return (
        degrees_apart(a_angle, b_angle) <= LINE_DEGREES
        and first.u[0] * second.u[0] + first.u[1] * second.u[1] > 0
        and abs(a_centre - b_centre) <= LINE_M
        and abs(a_thick - b_thick) <= LINE_M
    )


def lines_of(walls: Sequence[Wall]) -> list[list[int]]:
    parent = list(range(len(walls)))
    for k, m in _pairs_on_one_line(walls):
        parent[_root(parent, m)] = _root(parent, k)
    groups: dict[int, list[int]] = {}
    for k in range(len(walls)):
        groups.setdefault(_root(parent, k), []).append(k)
    return list(groups.values())


def _root(parent: list[int], k: int) -> int:
    while parent[k] != k:
        parent[k] = parent[parent[k]]
        k = parent[k]
    return k


def _pairs_on_one_line(walls: Sequence[Wall]) -> list[tuple[int, int]]:
    ordered = sorted(range(len(walls)), key=lambda k: walls[k].axis[1])
    keys = [walls[k].axis[1] for k in ordered]
    pairs = []
    for x, k in enumerate(ordered):
        end = bisect.bisect_right(keys, keys[x] + CENTRE_STEP_M + LINE_M)
        pairs.extend((k, m) for m in ordered[x + 1 : end] if on_one_line(walls[k], walls[m]))
    return pairs


@dataclass
class Linework:
    """The lines a wall can be drawn with: every barrier on the page, less dashes and extension lines."""

    every: np.ndarray
    pens: np.ndarray
    metres: float

    @cached_property
    def lines(self) -> list[LineString]:
        return [LineString([row[:2], row[2:]]) for row in self.every]

    @cached_property
    def tree(self) -> STRtree:
        return STRtree(self.lines)

    @cached_property
    def angles(self) -> np.ndarray:
        run = self.every[:, 2:] - self.every[:, :2]
        return np.degrees(np.arctan2(run[:, 1], run[:, 0])) % 180


def footprint(points: Iterable[np.ndarray]) -> Polygon:
    return Polygon([tuple(float(v) for v in point) for point in points])

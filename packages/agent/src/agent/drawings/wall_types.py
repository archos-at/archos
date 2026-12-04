"""A wall read from a plan's lines: two parallel face lines a wall's thickness apart, or two arcs about one centre."""

from __future__ import annotations

import math
from collections.abc import Iterable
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

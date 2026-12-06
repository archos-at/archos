"""Rooms as the holes the walls leave, and the room at a click with the small rooms that open only into it."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.sheet_types import Point
from agent.drawings.wall_types import DOORS
from agent.drawings.wall_types import WAYS
from agent.drawings.wall_types import Wall

CLOSE_M = 0.08  # closes notches at door frames and jambs narrower than twice this
NECK_M = 0.15  # half the narrowest passage between two rooms: a wall stopping a hand's breadth short is no way through
MIN_CELL_M2 = 0.5
CABIN_M2 = 3.0  # a WC or shower cabin is smaller than this
ANNEX_M2 = 6.0  # a shower room or a niche off a room, when the plan's labels say it has no name of its own
PROBES = (-0.3, 0.0, 0.3)
SMALLER = 0.6  # an annex is clearly smaller than the room it opens off: two tiny rooms side by side are two

Links = dict[int, set[int]]


def cells(walls: Sequence[Wall], metres: float) -> list[Polygon]:
    if not walls:
        return []
    grow = CLOSE_M / metres
    grown = shapely.unary_union([wall.strip.buffer(grow, join_style="mitre") for wall in walls])
    parts = list(shapely.get_parts(grown))
    holes = [Polygon(ring) for part in parts for ring in part.interiors]
    return [piece for hole in holes for piece in _hole_split_at_necks(hole, parts, metres)]


def _hole_split_at_necks(hole: Polygon, parts: list[Polygon], metres: float) -> list[Polygon]:
    grow = CLOSE_M / metres
    islands = [p.buffer(-grow, join_style="mitre") for p in parts if hole.contains(p)]
    room = hole.buffer(grow, join_style="mitre").difference(shapely.unary_union(islands or [Polygon()]))
    neck = NECK_M / metres
    split = room.buffer(-neck, join_style="mitre").buffer(neck, join_style="mitre")
    return [piece for piece in shapely.get_parts(split) if piece.area * metres**2 >= MIN_CELL_M2]


def room_at(
    walls: Sequence[Wall], found: Sequence[Polygon], metres: float, point: Point, labels: Sequence[Point] | None
) -> list[Polygon]:
    here = ShapelyPoint(point)
    me = next((k for k, cell in enumerate(found) if cell.contains(here)), None)
    if me is None:
        return []
    tree = STRtree(list(found))
    reach = 2 * CLOSE_M / metres
    leaf = linked([w.strip for w in walls if w.role in DOORS], found, tree, reach)
    way = linked([w.strip for w in walls if w.role in WAYS], found, tree, reach)
    marks = [ShapelyPoint(*mark) for mark in labels or ()]
    limit = ANNEX_M2 if labels is not None else CABIN_M2
    small = {
        k
        for k in leaf
        if k != me and found[k].area * metres**2 < limit and not any(found[k].contains(mark) for mark in marks)
    }
    annex = [
        found[k]
        for group in _cabins_in_a_row(small, leaf, way)
        if _opens_only_into(group, me, leaf, way) and sum(found[k].area for k in group) <= SMALLER * found[me].area
        for k in group
    ]
    return [found[me], *annex]


def _cabins_in_a_row(small: set[int], leaf: Links, way: Links) -> list[set[int]]:
    seen: set[int] = set()
    groups = []
    for k in sorted(small):
        if k in seen:
            continue
        group = _linked_small_cells(k, small, leaf, way)
        seen |= group
        groups.append(group)
    return groups


def _linked_small_cells(k: int, small: set[int], leaf: Links, way: Links) -> set[int]:
    group: set[int] = set()
    todo = [k]
    while todo:
        x = todo.pop()
        if x not in group:
            group.add(x)
            todo.extend(j for j in leaf.get(x, set()) | way.get(x, set()) if j in small)
    return group


def _opens_only_into(group: set[int], me: int, leaf: Links, way: Links) -> bool:
    outside = set().union(*(way.get(x, set()) | leaf.get(x, set()) for x in group)) - group
    return outside == {me} and any(me in leaf.get(x, set()) for x in group)


def linked(doors: list[Polygon], found: Sequence[Polygon], tree: STRtree, reach: float) -> Links:
    out: Links = {}
    for door in doors:
        front, back = _cells_straight_across(door, found, tree, reach)
        pairs = [(a, b) for a in front for b in back - {a}]
        for a, b in pairs:
            out.setdefault(a, set()).add(b)
            out.setdefault(b, set()).add(a)
    return out


def _cells_straight_across(
    door: Polygon, found: Sequence[Polygon], tree: STRtree, reach: float
) -> tuple[set[int], set[int]]:
    rectangle = door.minimum_rotated_rectangle
    corners = np.asarray(rectangle.exterior.coords[:4])
    first, second = corners[1] - corners[0], corners[2] - corners[1]
    run, cross = (first, second) if np.linalg.norm(first) >= np.linalg.norm(second) else (second, first)
    if np.linalg.norm(run) == 0:
        return set(), set()
    u = run / np.linalg.norm(run)
    n = np.array([-u[1], u[0]])
    half = np.linalg.norm(cross) / 2
    middle = np.asarray(rectangle.centroid.coords[0])
    frame = (middle, u, np.linalg.norm(run), n, half + reach)
    return _cells_on_side(frame, 1, found, tree), _cells_on_side(frame, -1, found, tree)


def _cells_on_side(
    frame: tuple[np.ndarray, np.ndarray, float, np.ndarray, float], sign: int, found: Sequence[Polygon], tree: STRtree
) -> set[int]:
    middle, u, length, n, offset = frame
    hit = set()
    for share in PROBES:
        probe = ShapelyPoint(*(middle + u * share * length + sign * n * offset))
        hit |= {int(k) for k in tree.query(probe) if found[int(k)].contains(probe)}
    return hit

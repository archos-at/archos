"""The room at a click read from the plan's walls: the hole they leave, with the small rooms that open only into it."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_walls import read_walls
from agent.drawings.wall_rooms import CLOSE_M
from agent.drawings.wall_rooms import linked
from agent.drawings.wall_rooms import room_at
from agent.drawings.wall_types import Role
from agent.drawings.wall_types import Wall

MERGE_STEPS_M = (0.1, 0.2, 0.3, 0.5)
DOOR_WIDE_M = 1.2  # wider than a door: an opening this wide may as well join two rooms as part them


@dataclass(frozen=True)
class WalledRoom:
    polygon: Polygon  # one outline round the room and its annexes, drawn on the faces of the walls
    area_pt2: float  # the cells themselves: piers inside and the walls between the room and its annexes left out
    annexes: int
    islands: int
    main_pt2: float  # the clicked room alone, without its annexes
    piers_pt2: float  # the piers and shafts standing inside, left out of area_pt2
    wide_m: tuple[float, ...]  # openings wider than a door the outline is closed across, widest first


def walled_room(sheet: Sheet, point: Point, metres: float) -> WalledRoom | None:
    plan = read_walls(sheet, metres, point)
    labels = [figure.centre for figure in sheet.figures if figure.text.strip()]
    parts = room_at(plan.walls, plan.cells, metres, point, labels)
    if not parts:
        return None
    if plan.box is not None and not shapely.box(*plan.box).buffer(-1.0 / metres).contains(parts[0]):
        return None  # it runs out of the window read: not a room this reading can close
    return walled_of(plan.walls, plan.cells, parts, metres, [ShapelyPoint(*label) for label in labels])


def walled_of(
    walls: Sequence[Wall], cells: Sequence[Polygon], parts: list[Polygon], metres: float, marks: Sequence[ShapelyPoint]
) -> WalledRoom:
    """The room the cells in parts make, the first the room itself and the rest its annexes."""
    merged = _one_outline(parts, metres)
    if merged is None:
        parts = parts[:1]
        merged = parts[0]
    holes = [Polygon(ring) for part in parts for ring in part.interiors]
    return WalledRoom(
        Polygon(merged.exterior),
        sum(part.area for part in parts),
        len(parts) - 1,
        len(holes),
        parts[0].area,
        sum(hole.area for hole in holes),
        _wide_openings(walls, cells, parts, metres, marks),
    )


def _wide_openings(
    walls: Sequence[Wall], cells: Sequence[Polygon], parts: list[Polygon], metres: float, marks: Sequence[ShapelyPoint]
) -> tuple[float, ...]:
    me = next(k for k, cell in enumerate(cells) if cell is parts[0])
    tree = STRtree(list(cells))
    reach = 2 * CLOSE_M / metres
    wide = []
    for wall in walls:
        if wall.role is not Role.OPENING or wall.length_m <= DOOR_WIDE_M:
            continue
        across = linked([wall.strip], cells, tree, reach).get(me, set())
        if any(_unnamed(cells[k], marks) for k in across):
            wide.append(wall.length_m)
    return tuple(sorted(wide, reverse=True))


def _unnamed(cell: Polygon, marks: Sequence[ShapelyPoint]) -> bool:
    return not any(cell.contains(mark) for mark in marks)


def _one_outline(parts: list[Polygon], metres: float) -> Polygon | None:
    union = shapely.unary_union(parts)
    if isinstance(union, Polygon):
        return union
    for step in MERGE_STEPS_M:
        grow = step / metres
        merged = union.buffer(grow, join_style="mitre").buffer(-grow, join_style="mitre")
        if isinstance(merged, Polygon):
            return merged
    return None

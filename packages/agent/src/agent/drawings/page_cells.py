"""The wall cells of a whole page: read at once up to a budget of lines, in overlapping tiles above it."""

from __future__ import annotations

import math
from dataclasses import dataclass

import shapely
from shapely.geometry import Polygon

from agent.drawings.sheet_probe import index_of
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_walls import WHOLE_PAGE_SEGMENTS
from agent.drawings.sheet_walls import WINDOW_HALF_M
from agent.drawings.sheet_walls import WINDOW_STEP_M
from agent.drawings.sheet_walls import read_walls
from agent.drawings.wall_types import Wall

TILE_STEP_M = 2 * WINDOW_HALF_M - WINDOW_STEP_M  # 60 m tiles overlap by 10 m: a room up to 10 m across is whole in one
TILE_SEGMENTS = WHOLE_PAGE_SEGMENTS


@dataclass(frozen=True)
class PageCells:
    walls: tuple[Wall, ...]
    cells: tuple[Polygon, ...]  # each room the walls close, doors shut, once
    metres: float
    tiles: int
    weight: float = 0.0  # without walls: the line weight whose faces the cells are


@dataclass(frozen=True)
class TooDense:
    segments: int  # the most lines one tile holds


def page_cells(sheet: Sheet, metres: float) -> PageCells | TooDense:
    if len(sheet.segments) <= WHOLE_PAGE_SEGMENTS:
        plan = read_walls(sheet, metres, (sheet.width_pt / 2, sheet.height_pt / 2))
        return PageCells(plan.walls, plan.cells, metres, 1)
    index = index_of(sheet)
    tiles = [(centre, len(index.near_box(*_box(centre, metres)))) for centre in _centres(sheet, metres)]
    densest = max((count for _, count in tiles), default=0)
    if densest > TILE_SEGMENTS:
        return TooDense(densest)
    walls: list[Wall] = []
    cells: list[Polygon] = []
    read = [centre for centre, count in tiles if count]
    for centre in read:
        plan = read_walls(sheet, metres, centre)
        inner = shapely.box(*_box(centre, metres)).buffer(-1.0 / metres)
        walls.extend(plan.walls)
        cells.extend(cell for cell in plan.cells if inner.contains(cell) and not _seen(cell, cells))
    return PageCells(tuple(walls), tuple(cells), metres, len(read))


def _centres(sheet: Sheet, metres: float) -> list[Point]:
    half, step = WINDOW_HALF_M / metres, TILE_STEP_M / metres
    across = max(1, math.ceil((sheet.width_pt - 2 * half) / step) + 1)
    down = max(1, math.ceil((sheet.height_pt - 2 * half) / step) + 1)
    return [(half + column * step, half + row * step) for row in range(down) for column in range(across)]


def _box(centre: Point, metres: float) -> tuple[float, float, float, float]:
    half = WINDOW_HALF_M / metres
    return centre[0] - half, centre[1] - half, centre[0] + half, centre[1] + half


def _seen(cell: Polygon, kept: list[Polygon]) -> bool:
    inside = cell.representative_point()
    return any(other.contains(inside) for other in kept)

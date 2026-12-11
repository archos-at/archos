"""The cells of a page: its walls' up to a budget of lines, the faces of its line weights above, or too dense."""

from __future__ import annotations

import math
from dataclasses import dataclass

from shapely.geometry import Polygon

from agent.drawings.room_levels import Levels
from agent.drawings.sheet_lines import barriers
from agent.drawings.sheet_probe import index_of
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_walls import WHOLE_PAGE_SEGMENTS
from agent.drawings.sheet_walls import WINDOW_HALF_M
from agent.drawings.sheet_walls import WINDOW_STEP_M
from agent.drawings.sheet_walls import read_walls
from agent.drawings.wall_types import Wall

TILE_STEP_M = 2 * WINDOW_HALF_M - WINDOW_STEP_M
TILE_SEGMENTS = WHOLE_PAGE_SEGMENTS


@dataclass(frozen=True)
class PageCells:
    walls: tuple[Wall, ...]
    cells: tuple[Polygon, ...]  # each room the walls close, doors shut, once
    metres: float
    weight: float = 0.0  # without walls: the line weight whose faces the cells are


@dataclass(frozen=True)
class TooDense:
    segments: int  # the most lines one part of the page 60 m across holds


def page_cells(sheet: Sheet, metres: float) -> PageCells | TooDense:
    if len(sheet.segments) <= WHOLE_PAGE_SEGMENTS:
        plan = read_walls(sheet, metres, (sheet.width_pt / 2, sheet.height_pt / 2))
        return PageCells(plan.walls, plan.cells, metres)
    index = index_of(sheet)
    densest = max((len(index.near_box(*_box(centre, metres))) for centre in _centres(sheet, metres)), default=0)
    if densest > TILE_SEGMENTS:
        return TooDense(densest)
    levels = Levels(sheet, barriers(sheet, range(len(sheet.segments))), metres)
    return weight_cells(levels) or PageCells((), (), metres)


def weight_cells(levels: Levels) -> PageCells | None:
    level = next((level for level in levels if level.faces), None)
    return None if level is None else PageCells((), tuple(level.drawn), levels.metres, level.weight)


def _centres(sheet: Sheet, metres: float) -> list[Point]:
    half, step = WINDOW_HALF_M / metres, TILE_STEP_M / metres
    across = max(1, math.ceil((sheet.width_pt - 2 * half) / step) + 1)
    down = max(1, math.ceil((sheet.height_pt - 2 * half) / step) + 1)
    return [(half + column * step, half + row * step) for row in range(down) for column in range(across)]


def _box(centre: Point, metres: float) -> tuple[float, float, float, float]:
    half = WINDOW_HALF_M / metres
    return centre[0] - half, centre[1] - half, centre[0] + half, centre[1] + half

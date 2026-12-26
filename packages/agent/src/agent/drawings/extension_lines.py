"""Extension lines: the lines that carry a dimension's marks out from the building. Never a wall face."""

from __future__ import annotations

import math

from agent.drawings.sheet_figures import is_numeric
from agent.drawings.sheet_probe import index_of
from agent.drawings.sheet_scale import dimension_ends
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

ON_MARK_PT = 1.0
PAST_MARK_PT = 8.0
SQUARE_DEGREES = 5.0
SQUARE = math.sin(math.radians(SQUARE_DEGREES))


def extension_lines(sheet: Sheet) -> frozenset[int]:
    kept = sheet.memo.get("extension_lines")
    if kept is None:
        kept = sheet.memo["extension_lines"] = frozenset(_extension_lines(sheet))
    return kept


def _marks(sheet: Sheet) -> set[tuple[Point, Point]]:
    """Each dimension's two marks with the direction of its line."""
    marks: set[tuple[Point, Point]] = set()
    for figure in sheet.figures:
        if not is_numeric(figure):
            continue
        ends = dimension_ends(sheet, figure)
        if ends is None:
            continue
        (ax, ay), (bx, by) = ends
        length = math.hypot(bx - ax, by - ay)
        if length < figure.height:
            continue  # shorter than its own number: the reading fell onto another line, a wall face
        unit = (round((bx - ax) / length, 4), round((by - ay) / length, 4))
        marks |= {((round(ax, 2), round(ay, 2)), unit), ((round(bx, 2), round(by, 2)), unit)}
    return marks


def _extension_lines(sheet: Sheet) -> set[int]:
    out: set[int] = set()
    for mark, direction in _marks(sheet):
        out |= _lines_ending_at_mark(sheet, mark, direction)
    return out


def _lines_ending_at_mark(sheet: Sheet, mark: Point, direction: Point) -> set[int]:
    mx, my = mark
    reach = PAST_MARK_PT
    near = index_of(sheet).near_box(mx - reach, my - reach, mx + reach, my + reach)
    through = index_of(sheet).touching(near, mark, direction, 0.0, 2 * ON_MARK_PT)
    return {index for index in through if _ends_at_mark(sheet.segments.ends(index), mark, direction)}


def _ends_at_mark(ends: tuple[float, float, float, float], mark: Point, direction: Point) -> bool:
    x0, y0, x1, y1 = ends
    (mx, my), (ux, uy) = mark, direction
    length = math.hypot(x1 - x0, y1 - y0)
    if length < 1e-6:
        return False
    vx, vy = (x1 - x0) / length, (y1 - y0) / length
    if abs(vx * ux + vy * uy) > SQUARE or abs((mx - x0) * vy - (my - y0) * vx) > ON_MARK_PT:
        return False  # not square to the dimension line, or not through its mark
    along = (mx - x0) * vx + (my - y0) * vy
    return -ON_MARK_PT <= along <= length + ON_MARK_PT and min(along, length - along) <= PAST_MARK_PT

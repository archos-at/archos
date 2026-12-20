"""Which lines of a sheet can bound a room, and the pen each is drawn with."""

from __future__ import annotations

import math
from collections.abc import Sequence

from agent.drawings import sheet_probe
from agent.drawings.sheet_types import Sheet

FAINT_STROKE = 0.8
FAINT_FILL = 0.95
FILLED = math.inf


def drawn_weight(weight: float) -> float:
    return weight if weight != FILLED else 0.0


def weight_of(sheet: Sheet, index: int) -> float:
    return FILLED if sheet.segments.flags[index] & 2 else round(float(sheet.segments.widths[index]), 2)


def _lightness(colour: int) -> float:
    red, green, blue = (colour >> 16) & 255, (colour >> 8) & 255, colour & 255
    return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255


def faint(sheet: Sheet, index: int) -> bool:
    table = sheet.segments
    limit = FAINT_FILL if table.flags[index] & 2 else FAINT_STROKE
    return _lightness(table.colours[index]) >= limit


def barriers(sheet: Sheet, near: Sequence[int]) -> list[int]:
    table = sheet.segments
    out = []
    for index in near:
        if table.flags[index] & 1 or faint(sheet, index):
            continue
        x0, y0, x1, y1 = table.ends(index)
        if math.hypot(x1 - x0, y1 - y0) > sheet_probe.MERGE_PT:
            out.append(index)
    return out

from __future__ import annotations

from collections import deque

import numpy as np

from agent.drawings import sheet_reading
from agent.drawings import sheet_symbols
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

INK = 200
RASTER_PX_PER_PT = 2.0
MAX_RASTER_SIDE_PX = 6000
MAX_CANDIDATES = 600
SCAN_EXEMPLAR_PT = 14.0


def _raster(sheet: Sheet) -> tuple[np.ndarray, float]:
    long_pt = max(sheet.width_pt, sheet.height_pt)
    side = min(MAX_RASTER_SIDE_PX, round(long_pt * RASTER_PX_PER_PT))
    image = sheet_reading.page_image(sheet, side).convert("L")
    return np.asarray(image) < INK, sheet_reading.factor_of(sheet, image)


def _neighbours(ink: np.ndarray, seen: np.ndarray, y: int, x: int) -> list[tuple[int, int]]:
    height, width = ink.shape
    return [
        (ny, nx)
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1))
        if 0 <= ny < height and 0 <= nx < width and ink[ny, nx] and not seen[ny, nx]
    ]


def _flood(ink: np.ndarray, seen: np.ndarray, y: int, x: int) -> tuple[int, int, int, int]:
    seen[y, x] = True
    queue = deque([(y, x)])
    x0 = x1 = x
    y0 = y1 = y
    while queue:
        cy, cx = queue.popleft()
        x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
        for ny, nx in _neighbours(ink, seen, cy, cx):
            seen[ny, nx] = True
            queue.append((ny, nx))
    return int(x0), int(y0), int(x1) + 1, int(y1) + 1


def _components(ink: np.ndarray) -> list[tuple[int, int, int, int]]:
    seen = np.zeros(ink.shape, dtype=bool)
    return [_flood(ink, seen, y, x) for y, x in zip(*np.nonzero(ink), strict=True) if not seen[y, x]]


def _blobs(sheet: Sheet) -> list[Box]:
    kept = sheet.memo.get("raster_blobs")
    if kept is None:
        ink, factor = _raster(sheet)
        boxes = [(x0 / factor, y0 / factor, x1 / factor, y1 / factor) for x0, y0, x1, y1 in _components(ink)]
        kept = sheet.memo["raster_blobs"] = [box for box in boxes if sheet_symbols.symbol_sized(box)]
    return kept


def _within(box: Box, area: Box) -> bool:
    return box[0] >= area[0] and box[1] >= area[1] and box[2] <= area[2] and box[3] <= area[3]


def candidates(sheet: Sheet, area: Box) -> list[Box]:
    if sheet.scan or not len(sheet.segments):
        found = [box for box in _blobs(sheet) if _within(box, area)]
    else:
        found = sheet_symbols.groups_in(sheet, area)
    largest = sorted(found, key=lambda box: (box[2] - box[0]) * (box[3] - box[1]), reverse=True)[:MAX_CANDIDATES]
    return sorted(largest, key=lambda box: (round(box[1], 1), round(box[0], 1)))


def exemplar_at(sheet: Sheet, point: Point) -> Box:
    if not sheet.scan and len(sheet.segments):
        found = sheet_symbols.symbol_at(sheet, point)
        if found is not None:
            return found
    holding = [box for box in _blobs(sheet) if box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]]
    if holding:
        return min(holding, key=lambda box: (box[2] - box[0]) * (box[3] - box[1]))
    half = SCAN_EXEMPLAR_PT / 2
    return point[0] - half, point[1] - half, point[0] + half, point[1] + half

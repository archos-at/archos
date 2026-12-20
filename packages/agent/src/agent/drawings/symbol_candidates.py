from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_figures
from agent.drawings import sheet_marks
from agent.drawings import sheet_reading
from agent.drawings import sheet_scale
from agent.drawings import sheet_symbols
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

INK = 200
RASTER_PX_PER_PT = 2.0
MAX_RASTER_SIDE_PX = 6000
MAX_CANDIDATES = 600
NEAR_POINT_PT = 6.0
MIN_TEXT_LETTERS = 3
DIMENSION_END_FIGURES = 3.0


@dataclass(frozen=True)
class Places:
    boxes: tuple[Box, ...]
    left_out: int = 0
    unread: tuple[Box, ...] = ()


def _raster(sheet: Sheet) -> tuple[np.ndarray, float]:
    long_pt = max(sheet.width_pt, sheet.height_pt)
    side = min(MAX_RASTER_SIDE_PX, round(long_pt * RASTER_PX_PER_PT))
    image = sheet_reading.page_image(sheet, side).convert("L")
    return np.asarray(image) < INK, sheet_reading.factor_of(sheet, image)


def _components(ink: np.ndarray) -> list[tuple[int, int, int, int]]:
    from scipy import ndimage

    labelled, _ = ndimage.label(ink)
    return [(cols.start, rows.start, cols.stop, rows.stop) for rows, cols in ndimage.find_objects(labelled) if rows]


def _blobs(sheet: Sheet) -> list[Box]:
    kept = sheet.memo.get("raster_blobs")
    if kept is None:
        ink, factor = _raster(sheet)
        boxes = [(x0 / factor, y0 / factor, x1 / factor, y1 / factor) for x0, y0, x1, y1 in _components(ink)]
        kept = sheet.memo["raster_blobs"] = [box for box in boxes if sheet_symbols.symbol_sized(box)]
    return kept


def _within(box: Box, area: Box) -> bool:
    return box[0] >= area[0] and box[1] >= area[1] and box[2] <= area[2] and box[3] <= area[3]


def _whole(sheet: Sheet) -> Box:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _drawn(sheet: Sheet) -> bool:
    return not sheet.scan and bool(len(sheet.segments))


def _grouped(sheet: Sheet, area: Box) -> sheet_symbols.Grouped:
    if not _drawn(sheet):
        return sheet_symbols.Grouped(tuple(box for box in _blobs(sheet) if _within(box, area)))
    if area == _whole(sheet):
        if "symbol_groups" not in sheet.memo:
            sheet.memo["symbol_groups"] = sheet_symbols.groups_in(sheet, area)
        return sheet.memo["symbol_groups"]
    return sheet_symbols.groups_in(sheet, area)


def _symbol_sized(sheet: Sheet, area: Box) -> list[Box]:
    return list(_grouped(sheet, area).boxes)


def _printed(sheet: Sheet) -> list[Box]:
    return [figure.box for figure in sheet.figures if figure.text.strip()]


def _marks(sheet: Sheet) -> tuple[frozenset[Box], list[Box]]:
    kept = sheet.memo.get("sheet_marks")
    if kept is None:
        found = _symbol_sized(sheet, _whole(sheet))
        runs = sheet_marks.glyph_runs(found)
        glyphs = frozenset(found[n] for run in runs for n in run)
        worded = [figure.box for figure in sheet.figures if sum(c.isalpha() for c in figure.text) >= MIN_TEXT_LETTERS]
        lines = [*worded, *(sheet_marks.around([found[n] for n in run]) for run in runs)]
        printed = _printed(sheet)
        symbols = [box for box in found if box not in glyphs and not sheet_marks.mostly_inside(box, printed)]
        kept = sheet.memo["sheet_marks"] = (glyphs, sheet_marks.legend_areas(symbols, lines))
    return kept


def _key_lines(sheet: Sheet) -> list[Box]:
    kept = sheet.memo.get("key_lines")
    if kept is None:
        stamped = {index for block in sheet_figures.room_stamps(sheet.figures) for index in block}
        kept = sheet.memo["key_lines"] = [
            figure.box
            for index, figure in enumerate(sheet.figures)
            if index not in stamped and sum(c.isalpha() for c in figure.text) >= MIN_TEXT_LETTERS
        ]
    return kept


def explained_beside(sheet: Sheet, box: Box) -> bool:
    return sheet_marks.key_text(box, _key_lines(sheet)) is not None


def in_legend(sheet: Sheet, box: Box) -> bool:
    return sheet_marks.centre_in(box, _marks(sheet)[1])


def _a_symbol(sheet: Sheet, box: Box, glyphs: frozenset[Box], legend: list[Box], printed: list[Box]) -> bool:
    return (
        box not in glyphs
        and not sheet_marks.centre_in(box, legend)
        and not sheet_marks.mostly_inside(box, printed)
        and not _dimension_end(sheet, box)
    )


def _dimension_ends(sheet: Sheet) -> list[tuple[Point, float]]:
    kept = sheet.memo.get("dimension_end_marks")
    if kept is None:
        kept = sheet.memo["dimension_end_marks"] = [
            (end, figure.height)
            for figure in sheet.figures
            if (ends := sheet_scale.dimension_ends(sheet, figure)) is not None
            for end in ends
        ]
    return kept


def _dimension_end(sheet: Sheet, box: Box) -> bool:
    side = max(box[2] - box[0], box[3] - box[1])
    return any(
        side <= DIMENSION_END_FIGURES * height
        and box[0] - height <= x <= box[2] + height
        and box[1] - height <= y <= box[3] + height
        for (x, y), height in _dimension_ends(sheet)
    )


def places(sheet: Sheet, area: Box) -> Places:
    glyphs, legend = _marks(sheet)
    printed = _printed(sheet)
    grouped = _grouped(sheet, area)
    found = [box for box in grouped.boxes if _a_symbol(sheet, box, glyphs, legend, printed)]
    ordered = sorted(sheet_marks.one_per_symbol(found), key=lambda box: (round(box[1], 1), round(box[0], 1)))
    return Places(tuple(ordered[:MAX_CANDIDATES]), max(0, len(ordered) - MAX_CANDIDATES), grouped.unread)


def candidates(sheet: Sheet, area: Box) -> list[Box]:
    return list(places(sheet, area).boxes)


def _gap(box: Box, point: Point) -> float:
    dx = max(box[0] - point[0], 0.0, point[0] - box[2])
    dy = max(box[1] - point[1], 0.0, point[1] - box[3])
    return float(np.hypot(dx, dy))


def exemplar_in(sheet: Sheet, area: Box) -> Box | None:
    inside = [box for box in _symbol_sized(sheet, area) if _within(box, area)]
    if inside:
        return max(inside, key=lambda box: (box[2] - box[0]) * (box[3] - box[1]))
    return exemplar_at(sheet, ((area[0] + area[2]) / 2, (area[1] + area[3]) / 2))


def exemplar_at(sheet: Sheet, point: Point) -> Box | None:
    if _drawn(sheet):
        found = sheet_symbols.symbol_at(sheet, point)
        if found is not None:
            return found
    near = [box for box in _symbol_sized(sheet, _whole(sheet)) if _gap(box, point) <= NEAR_POINT_PT]
    if not near:
        return None
    return min(near, key=lambda box: (_gap(box, point), (box[2] - box[0]) * (box[3] - box[1])))

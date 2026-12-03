from __future__ import annotations

import io
from collections.abc import Sequence

import numpy as np

from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.symbol_groups import Group

PAGE_PX = sheet_reading.IMAGE_LONG_SIDE_PX
TILE_PX = 160
GAP_PX = 6
MIN_SIDE_PX = 280
SYMBOL_PX = 128
RENDER_SIDES = (2000, 4000, 8000)
CONTEXT = 1.0
FADE = 0.6
COLUMNS = 3
SHOWN = 9
NAMED_SHOWN = 3
FRAME = (220, 40, 40)
NUMBER_PX = 18


def _size(box: Box) -> float:
    return max(box[2] - box[0], box[3] - box[1])


def _font(size: int):
    from PIL import ImageFont

    return ImageFont.load_default(size=size)


def _render(sheet: Sheet, boxes: Sequence[Box]):
    long_pt = max(sheet.width_pt, sheet.height_pt)
    wanted = SYMBOL_PX / max(float(np.median([_size(box) for box in boxes])), 1.0) * long_pt
    side = next((side for side in RENDER_SIDES if side >= wanted), RENDER_SIDES[-1])
    image = sheet_reading.page_image(sheet, side).convert("RGB")
    return image, sheet_reading.factor_of(sheet, image)


def _tile(image, factor: float, box: Box, number: str):
    from PIL import Image
    from PIL import ImageDraw

    reach = _size(box) * (0.5 + CONTEXT / 2)
    middle = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    left, top = round((middle[0] - reach) * factor), round((middle[1] - reach) * factor)
    side = max(1, round(2 * reach * factor))
    tile = Image.new("RGB", (side, side), "white")
    tile.paste(image.crop((left, top, left + side, top + side)), (0, 0))
    tile = tile.resize((TILE_PX, TILE_PX), Image.LANCZOS)
    scale = TILE_PX / (2 * reach)
    frame = [(box[0] - middle[0] + reach) * scale - 2, (box[1] - middle[1] + reach) * scale - 2]
    frame += [(box[2] - middle[0] + reach) * scale + 2, (box[3] - middle[1] + reach) * scale + 2]
    tile = _faded_around(tile, frame)
    draw = ImageDraw.Draw(tile)
    draw.rectangle(frame, outline=FRAME, width=2)
    draw.text((4, 2), number, fill=FRAME, font=_font(NUMBER_PX))
    return tile


def _faded_around(tile, frame: Sequence[float]):
    from PIL import Image

    inside = tuple(round(value) for value in frame)
    faded = Image.blend(tile, Image.new("RGB", tile.size, "white"), FADE)
    faded.paste(tile.crop(inside), inside[:2])
    return faded


def _tiles(sheet: Sheet, boxes: Sequence[Box], numbers: Sequence[str]) -> list:
    image, factor = _render(sheet, boxes)
    return [_tile(image, factor, box, number) for box, number in zip(boxes, numbers, strict=True)]


def _board(rows: Sequence[Sequence]):
    from PIL import Image

    columns = max(len(row) for row in rows)
    width, height = columns * (TILE_PX + GAP_PX), len(rows) * (TILE_PX + GAP_PX)
    board = Image.new("RGB", (max(MIN_SIDE_PX, width), max(MIN_SIDE_PX, height)), "white")
    for row_number, row in enumerate(rows):
        for column, tile in enumerate(row):
            board.paste(tile, (column * (TILE_PX + GAP_PX), row_number * (TILE_PX + GAP_PX)))
    return board


def _encoded(image, kind: str = "PNG") -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, kind)
    return buffer.getvalue()


def _numbers(count: int) -> list[str]:
    return [str(number) for number in range(1, count + 1)]


def _spread(boxes: Sequence[Box], most: int) -> list[Box]:
    return list(boxes[:: max(1, -(-len(boxes) // most))][:most])


def closeups_png(sheet: Sheet, boxes: Sequence[Box]) -> bytes:
    shown = _spread(boxes, SHOWN)
    tiles = _tiles(sheet, shown, [""] * len(shown))
    return _encoded(_board([tiles[start : start + COLUMNS] for start in range(0, len(tiles), COLUMNS)]))


def example_png(sheet: Sheet, box: Box) -> bytes:
    return _encoded(_board([_tiles(sheet, [box], [""])]))


def _page(sheet: Sheet, boxes: Sequence[Box], numbers: Sequence[str], long_side: int = PAGE_PX):
    from PIL import ImageDraw

    image = sheet_reading.page_image(sheet, long_side).convert("RGB").copy()
    factor = sheet_reading.factor_of(sheet, image)
    draw = ImageDraw.Draw(image)
    for box, number in zip(boxes, numbers, strict=True):
        left, top, right, bottom = (value * factor for value in box)
        draw.rectangle((left - 3, top - 3, right + 3, bottom + 3), outline=FRAME, width=2)
        draw.text((right + 4, top - NUMBER_PX), number, fill=FRAME, font=_font(NUMBER_PX))
    return image


def page_png(sheet: Sheet, boxes: Sequence[Box]) -> bytes:
    return _encoded(_page(sheet, boxes, [""] * len(boxes)))


def named_jpeg(sheet: Sheet, found: Sequence[Group]) -> bytes:
    from PIL import Image

    page = _page(sheet, [], [])
    rows = [
        _tiles(sheet, group.members[:NAMED_SHOWN], [str(n)] * min(NAMED_SHOWN, len(group.members)))
        for n, group in enumerate(found, 1)
    ]
    board = _board(rows)
    sheet_image = Image.new("RGB", (max(page.width, board.width), page.height + board.height + GAP_PX), "white")
    sheet_image.paste(page, (0, 0))
    sheet_image.paste(board, (0, page.height + GAP_PX))
    return _encoded(sheet_image, "JPEG")

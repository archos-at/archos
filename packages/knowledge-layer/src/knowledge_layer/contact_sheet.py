import io
import math
from dataclasses import dataclass
from typing import Any

from agent.common.image_view_budget import PAGES_PER_CONTACT_SHEET

_GUTTER = 12
_GROUND = (138, 138, 138)
_LABEL_INK = (255, 255, 255)
_JPEG_QUALITY = 90


@dataclass(frozen=True)
class ContactSheet:
    jpeg: bytes
    width: int
    height: int
    first: int
    last: int
    pages: int
    columns: int
    tile_width: int


@dataclass(frozen=True)
class _Layout:
    columns: int
    rows: int
    scale: float
    band: int


def _layout_for(columns: int, count: int, cell: tuple[float, float], max_dim: int) -> _Layout:
    rows = math.ceil(count / columns)
    across = (max_dim - (columns + 1) * _GUTTER - columns) / (columns * cell[0])
    band = _band(min(across * cell[1], max_dim / rows))
    down = (max_dim - (rows + 1) * _GUTTER - rows * (band + 1)) / (rows * cell[1])
    return _Layout(columns, rows, min(across, down), band)


def _layout(count: int, cell: tuple[float, float], max_dim: int) -> _Layout:
    best = max(
        (_layout_for(columns, count, cell, max_dim) for columns in range(1, count + 1)), key=lambda layout: layout.scale
    )
    if best.scale <= 0:
        raise ValueError(f"{count} pages do not fit a contact sheet of {max_dim}px")
    return best


def _band(tile_height: float) -> int:
    return int(min(28, max(16, tile_height * 0.07)))


def _font(size: int) -> Any:
    from PIL import ImageFont

    try:
        return ImageFont.load_default(size=size)
    except OSError, TypeError:
        return ImageFont.load_default()


def render_pdf_contact_sheet(pdf: bytes, first: int, max_dim: int) -> ContactSheet | int:
    import pypdfium2 as pdfium

    from .pdfium_guard import pdfium_lock

    with pdfium_lock():
        document = pdfium.PdfDocument(pdf)
        try:
            pages = len(document)
            drawn = _drawn_pages(document, first, pages, max_dim) if 1 <= first <= pages else None
        finally:
            document.close()
    if drawn is None:
        return pages
    tiles, layout = drawn
    jpeg, width, height, tile_width = _composed(tiles, first, layout)
    last = first + len(tiles) - 1
    return ContactSheet(jpeg, width, height, first, last, pages, layout.columns, tile_width)


def _drawn_pages(document: Any, first: int, pages: int, max_dim: int) -> tuple[list[Any], _Layout]:
    last = min(pages, first + PAGES_PER_CONTACT_SHEET - 1)
    sizes = [document.get_page_size(index) for index in range(first - 1, last)]
    cell = (max(width for width, _ in sizes), max(height for _, height in sizes))
    layout = _layout(len(sizes), cell, max_dim)
    return [_drawn(document, index, layout.scale) for index in range(first - 1, last)], layout


def _drawn(document: Any, index: int, scale: float) -> Any:
    from .pdfium_guard import detached_pil
    from .pdfium_guard import pdfium_pause

    page = document[index]
    try:
        return detached_pil(page.render(scale=scale)).convert("RGB")
    finally:
        page.close()
        pdfium_pause()


def _composed(tiles: list[Any], first: int, layout: _Layout) -> tuple[bytes, int, int, int]:
    from PIL import Image
    from PIL import ImageDraw

    cell_width = max(tile.width for tile in tiles)
    cell_height = max(tile.height for tile in tiles)
    rows = math.ceil(len(tiles) / layout.columns)
    width = layout.columns * cell_width + (layout.columns + 1) * _GUTTER
    height = rows * (cell_height + layout.band) + (rows + 1) * _GUTTER
    sheet = Image.new("RGB", (width, height), _GROUND)
    draw = ImageDraw.Draw(sheet)
    font = _font(layout.band - 4)
    for offset, tile in enumerate(tiles):
        row, column = divmod(offset, layout.columns)
        left = _GUTTER + column * (cell_width + _GUTTER)
        top = _GUTTER + row * (cell_height + layout.band + _GUTTER)
        draw.text((left, top), str(first + offset), fill=_LABEL_INK, font=font)
        sheet.paste(tile, (left + (cell_width - tile.width) // 2, top + layout.band + (cell_height - tile.height) // 2))
    buffer = io.BytesIO()
    sheet.save(buffer, format="JPEG", quality=_JPEG_QUALITY)
    return buffer.getvalue(), width, height, cell_width

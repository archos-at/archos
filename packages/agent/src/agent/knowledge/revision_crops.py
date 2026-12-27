from __future__ import annotations

import io
from collections.abc import Sequence
from typing import Any

from agent.common.pdfium import drawn
from agent.common.pdfium import open_pdf

RENDER_LONG_SIDE_PX = 6000
CROP_LONG_SIDE_PX = 1024
MIN_PAD_SHARE = 0.06
OUTLINE_GREY = 140

Matrix = Sequence[float]
Share = tuple[float, float, float, float]


def inverse(matrix: Matrix) -> list[float]:
    a, b, c, d, e, f = matrix
    det = a * d - b * c
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]


def mapped(matrix: Matrix, box: Share) -> Share:
    a, b, c, d, e, f = matrix
    x0, y0, x1, y1 = box
    corners = [(a * x + c * y + e, b * x + d * y + f) for x in (x0, x1) for y in (y0, y1)]
    xs, ys = [p[0] for p in corners], [p[1] for p in corners]
    return min(xs), min(ys), max(xs), max(ys)


def bounds(region: dict[str, Any]) -> Share:
    return region["x"], region["y"], region["x"] + region["w"], region["y"] + region["h"]


def padded(box: Share) -> Share:
    x0, y0, x1, y1 = box
    pad = max(MIN_PAD_SHARE, 0.5 * max(x1 - x0, y1 - y0))
    return x0 - pad, y0 - pad, x1 + pad, y1 + pad


def render(pdf: bytes, page: int) -> Any:
    with open_pdf(pdf) as document:
        sheet = document[page - 1]
        image = drawn(sheet, scale=RENDER_LONG_SIDE_PX / max(sheet.get_width(), sheet.get_height()))
    return image.convert("L")


def crop(image: Any, box: Share, mark: Share) -> bytes:
    from PIL import ImageDraw

    width, height = image.size
    x0, y0, x1, y1 = (min(1.0, max(0.0, v)) for v in box)
    left, top = int(x0 * width), int(y0 * height)
    piece = image.crop((left, top, max(int(x1 * width), left + 1), max(int(y1 * height), top + 1))).copy()
    line = max(2, piece.width // 200)
    outline = [
        int(mark[0] * width) - left - 2 * line,
        int(mark[1] * height) - top - 2 * line,
        int(mark[2] * width) - left + 2 * line,
        int(mark[3] * height) - top + 2 * line,
    ]
    ImageDraw.Draw(piece).rectangle(outline, outline=OUTLINE_GREY, width=line)
    piece.thumbnail((CROP_LONG_SIDE_PX, CROP_LONG_SIDE_PX))
    buffer = io.BytesIO()
    piece.save(buffer, "PNG")
    return buffer.getvalue()

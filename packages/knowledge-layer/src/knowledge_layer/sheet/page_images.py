from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Any

from knowledge_layer.ingest import pdfium_lock
from knowledge_layer.view_regions import region_box_pt

MAX_SIDE_PX = 1568
MIN_SIDE_PX = 280
THUMBNAIL_SIDE_PX = 640
CLOSER_PAD_SHARE = 0.015
MAX_ASPECT = MAX_SIDE_PX / MIN_SIDE_PX * 0.95

Edges = tuple[float, float, float, float]


@dataclass(frozen=True)
class Shown:
    png: bytes
    region: Edges = (0.0, 0.0, 1.0, 1.0)
    stretch: tuple[float, float] = (1.0, 1.0)

    def on_page(self, box: Edges) -> Edges:
        left, top, right, bottom = self.region
        sx, sy = self.stretch
        width, height = right - left, bottom - top

        def x(share: float) -> float:
            return min(right, left + min(1.0, share * sx) * width)

        def y(share: float) -> float:
            return min(bottom, top + min(1.0, share * sy) * height)

        return x(box[0]), y(box[1]), x(box[2]), y(box[3])


def fitted(image: Any, max_side: int = MAX_SIDE_PX) -> tuple[bytes, tuple[float, float]]:
    from PIL import Image

    grey = image.convert("L")
    grey.thumbnail((max_side, max_side))
    width, height = grey.size
    padded_w, padded_h = max(width, MIN_SIDE_PX), max(height, MIN_SIDE_PX)
    if (padded_w, padded_h) != (width, height):
        canvas = Image.new("L", (padded_w, padded_h), 255)
        canvas.paste(grey, (0, 0))
        grey = canvas
    out = io.BytesIO()
    grey.save(out, "PNG")
    return out.getvalue(), (padded_w / width, padded_h / height)


def shown_jpeg(jpeg: bytes, max_side: int = MAX_SIDE_PX) -> Shown:
    from PIL import Image

    png, stretch = fitted(Image.open(io.BytesIO(jpeg)), max_side)
    return Shown(png=png, stretch=stretch)


def _spanning(low: float, high: float, span: float) -> tuple[float, float]:
    span = min(1.0, span)
    start = min(max(0.0, (low + high - span) / 2), 1.0 - span)
    return start, start + span


def closer_region(box: Edges, page_aspect: float) -> Edges:
    left, top = max(0.0, box[0] - CLOSER_PAD_SHARE), max(0.0, box[1] - CLOSER_PAD_SHARE)
    right, bottom = min(1.0, box[2] + CLOSER_PAD_SHARE), min(1.0, box[3] + CLOSER_PAD_SHARE)
    width_pt, height_pt = (right - left) * page_aspect, bottom - top
    if width_pt > height_pt * MAX_ASPECT:
        top, bottom = _spanning(top, bottom, width_pt / MAX_ASPECT)
    elif height_pt > width_pt * MAX_ASPECT:
        left, right = _spanning(left, right, height_pt / MAX_ASPECT / page_aspect)
    return left, top, right, bottom


def render_closer(source: str, page_number: int, box: Edges) -> Shown:
    import pypdfium2 as pdfium

    from knowledge_layer.view_rendering import _render_page_region

    with pdfium_lock():
        document = pdfium.PdfDocument(source)
        try:
            width_pt, height_pt = document[page_number - 1].get_size()
            wanted = closer_region(box, width_pt / height_pt if height_pt else 1.0)
            region = (wanted[0], wanted[1], wanted[2] - wanted[0], wanted[3] - wanted[1])
            image, width_pt, height_pt = _render_page_region(
                document, page_number, region, MAX_SIDE_PX, pdfium.PdfBitmap.new_native
            )
        finally:
            document.close()
    left_pt, top_pt, box_w, box_h = region_box_pt(region, width_pt, height_pt)
    png, stretch = fitted(image)
    rendered = (left_pt / width_pt, top_pt / height_pt, (left_pt + box_w) / width_pt, (top_pt + box_h) / height_pt)
    return Shown(png=png, region=rendered, stretch=stretch)


def render_page_grey(source: str | bytes, page_number: int, max_side: int) -> Any:
    import pypdfium2 as pdfium

    from knowledge_layer.ingest import detached_pil

    with pdfium_lock():
        document = pdfium.PdfDocument(source)
        try:
            image = _rendered(document[page_number - 1], max_side, detached_pil)
        finally:
            document.close()
    return image.convert("L")


def _rendered(page: Any, max_side: int, detached_pil: Any) -> Any:
    try:
        width_pt, height_pt = page.get_size()
        return detached_pil(page.render(scale=max_side / (max(width_pt, height_pt) or 1.0)))
    finally:
        page.close()

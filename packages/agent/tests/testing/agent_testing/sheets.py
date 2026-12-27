from __future__ import annotations

import functools
import io

import numpy as np
from knowledge_layer.sheet.figures import group_figures
from knowledge_layer.sheet.figures import overstruck_glyphs
from knowledge_layer.sheet.reader import read_sheet
from knowledge_layer_testing.drawing_sheets import FloorSheet
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import sheet_from_plain
from agent_testing.pictures import rendered_once


def sheet_of(page: SheetPage) -> Sheet:
    plain = read_sheet(build_sheet_pdf([page]), 1)
    return sheet_from_plain(plain, group_figures(plain["characters"]), overstruck_glyphs(plain["characters"]))


def floor(**options: object) -> tuple[FloorSheet, Sheet]:
    drawn = FloorSheet(**options)
    return drawn, sheet_of(drawn.page)


SCAN_PX_PER_PT = 2.0


def scanned(data: bytes, page: int = 1, *, seed: int = 7) -> bytes:
    from knowledge_layer.sheet.page_images import render_page_grey
    from PIL import Image

    frame = read_sheet(data, page)["page"]
    long_side = round(max(frame["width_pt"], frame["height_pt"]) * SCAN_PX_PER_PT)
    grey = np.asarray(render_page_grey(data, page, long_side), dtype=float)
    noise = np.random.default_rng(seed)
    grey = grey + noise.normal(0.0, 6.0, grey.shape)
    grey[noise.random(grey.shape) < 0.0005] = 90.0
    image = Image.fromarray(np.clip(grey, 0, 255).astype(np.uint8), "L")
    out = io.BytesIO()
    image.save(out, "PDF", resolution=72 * SCAN_PX_PER_PT)
    return out.getvalue()


def plan_sheet(data: bytes, page: int = 1) -> Sheet:
    plain = read_sheet(data, page)
    sheet = sheet_from_plain(plain, group_figures(plain["characters"]), overstruck_glyphs(plain["characters"]))
    sheet.memo[sheet_reading.PAGE_RENDER] = functools.partial(rendered_once, data, page)
    return sheet

from __future__ import annotations

from typing import Any

from agent.common.pdfium import drawn
from agent.common.pdfium import open_pdf


def render_page_grey(source: str | bytes, page_number: int, max_side: int) -> Any:
    with open_pdf(source) as document:
        page = document[page_number - 1]
        image = drawn(page, scale=max_side / (max(page.get_size()) or 1.0))
    return image.convert("L")

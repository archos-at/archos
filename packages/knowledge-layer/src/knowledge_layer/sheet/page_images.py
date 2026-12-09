from __future__ import annotations

from typing import Any

from knowledge_layer.pdfium_guard import pdfium_lock


def render_page_grey(source: str | bytes, page_number: int, max_side: int) -> Any:
    import pypdfium2 as pdfium

    from knowledge_layer.pdfium_guard import detached_pil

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

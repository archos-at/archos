from __future__ import annotations

import io
import threading

import pytest

from agent.common import pdfium as pdfium_lock_module

pdfium = pytest.importorskip("pypdfium2")


def test_the_lock_is_reentrant():
    with pdfium_lock_module.pdfium_lock(), pdfium_lock_module.pdfium_lock():
        pass


def test_a_detached_image_outlives_its_bitmap():
    doc = pdfium.PdfDocument.new()
    doc.new_page(200, 300)
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()

    with pdfium_lock_module.pdfium_lock():
        pdf = pdfium.PdfDocument(buf.getvalue())
        page = pdf[0]
        image = pdfium_lock_module.detached_pil(page.render(scale=1))
        page.close()
        pdf.close()

    assert image.size == (200, 300)
    assert image.getpixel((10, 10)) is not None


def test_close_bitmap_frees_a_foreign_bitmap_without_the_unsafe_close_warning(caplog) -> None:
    bitmap = pdfium.PdfBitmap.new_foreign(8, 8, pdfium.raw.FPDFBitmap_BGRA)
    assert bitmap.warn_on_close  # the warning this helper exists to switch off

    with caplog.at_level("WARNING", logger="pypdfium2"):
        pdfium_lock_module.close_bitmap(bitmap)

    assert bitmap.raw is None
    assert "potentially unsafe" not in caplog.text


def _pdf(pages: int = 1) -> bytes:
    document = pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(200, 300)
    buffer = io.BytesIO()
    document.save(buffer)
    document.close()
    return buffer.getvalue()


def test_an_open_document_holds_the_lock_and_closes_with_its_pages_before_it_lets_go():
    entered = threading.Event()

    def look() -> None:
        with pdfium_lock_module.open_pdf(_pdf()):
            entered.set()

    waiting = threading.Thread(target=look)
    with pdfium_lock_module.pdfium_lock():
        source = _pdf(2)
    with pdfium_lock_module.open_pdf(source) as document:
        page = document[1]
        waiting.start()
        assert not entered.wait(0.1)
    waiting.join(timeout=10)
    assert entered.is_set()
    assert document.raw is None and page.raw is None


def test_a_drawn_page_is_closed_and_its_picture_outlives_the_document():
    with pdfium_lock_module.open_pdf(_pdf()) as document:
        page = document[0]
        image = pdfium_lock_module.drawn(page, scale=1)
        assert page.raw is None
    assert image.size == (200, 300)
    assert image.getpixel((10, 10)) is not None

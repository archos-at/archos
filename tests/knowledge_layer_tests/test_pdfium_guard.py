from __future__ import annotations

import io

import pytest
from knowledge_layer import pdfium_guard as pdfium_lock_module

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

import io

import pypdfium2 as pdfium
import pytest
from knowledge_layer.contact_sheet import render_pdf_contact_sheet
from PIL import Image

from agent.common.image_view_budget import PAGES_PER_CONTACT_SHEET

SLIDE = (960, 540)
A4 = (595, 842)


def _pdf(*sizes: tuple[int, int]) -> bytes:
    document = pdfium.PdfDocument.new()
    for size in sizes:
        document.new_page(*size)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


@pytest.mark.parametrize("slides", [1, 9, 12, 15, 16])
def test_every_slide_fits_one_image_no_larger_than_a_page_look(slides):
    sheet = render_pdf_contact_sheet(_pdf(*[SLIDE] * slides), 1, 2048)

    assert (sheet.first, sheet.last, sheet.pages) == (1, slides, slides)
    assert max(sheet.width, sheet.height) <= 2048
    with Image.open(io.BytesIO(sheet.jpeg)) as shown:
        assert shown.size == (sheet.width, sheet.height)


@pytest.mark.parametrize(("slides", "columns"), [(9, 3), (12, 3), (15, 3)])
def test_the_layout_gives_each_slide_the_most_room(slides, columns):
    sheet = render_pdf_contact_sheet(_pdf(*[SLIDE] * slides), 1, 2048)

    assert sheet.columns == columns
    assert sheet.tile_width >= 600


def test_a_sheet_holds_at_most_its_pages_and_starts_where_asked():
    pdf = _pdf(*[SLIDE] * (PAGES_PER_CONTACT_SHEET + 4))

    first = render_pdf_contact_sheet(pdf, 1, 2048)
    rest = render_pdf_contact_sheet(pdf, PAGES_PER_CONTACT_SHEET + 1, 2048)

    assert (first.first, first.last) == (1, PAGES_PER_CONTACT_SHEET)
    assert (rest.first, rest.last, rest.pages) == (
        PAGES_PER_CONTACT_SHEET + 1,
        PAGES_PER_CONTACT_SHEET + 4,
        PAGES_PER_CONTACT_SHEET + 4,
    )


def test_a_page_past_the_end_answers_how_many_there_are():
    assert render_pdf_contact_sheet(_pdf(SLIDE, SLIDE), 3, 2048) == 2


def test_pages_of_two_sizes_each_stand_whole_in_their_cell():
    sheet = render_pdf_contact_sheet(_pdf(SLIDE, A4, SLIDE), 1, 1200)

    assert max(sheet.width, sheet.height) <= 1200
    with Image.open(io.BytesIO(sheet.jpeg)) as shown:
        assert shown.convert("RGB").getpixel((2, 2)) != (255, 255, 255)

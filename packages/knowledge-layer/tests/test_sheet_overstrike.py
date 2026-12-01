from __future__ import annotations

from knowledge_layer.sheet.figures import overstruck_glyphs
from knowledge_layer.sheet.reader import read_sheet
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf


def _characters(page: SheetPage) -> list[tuple]:
    return read_sheet(build_sheet_pdf([page]), 1)["characters"]


def test_different_glyphs_on_one_spot_are_overstruck() -> None:
    page = SheetPage()
    page.text(100, 690, "+15,54", size=8)
    page.text(100.5, 689.5, "+15,32", size=8)

    assert len(overstruck_glyphs(_characters(page))) == 2


def test_text_set_side_by_side_or_line_under_line_is_not() -> None:
    page = SheetPage()
    page.text(100, 690, "OK Dach +15,07", size=8)
    page.text(100, 681, "Wohnen 24,50", size=8)

    assert overstruck_glyphs(_characters(page)) == []

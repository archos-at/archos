from __future__ import annotations

from agent_testing.sheets import SheetPage
from agent_testing.sheets import sheet_of
from PIL import Image

from agent.drawings import sheet_reading


def test_page_pictures_of_all_sheets_together_stay_under_one_bound(monkeypatch):
    drawn: list[int] = []

    def render(long_side: int):
        drawn.append(long_side)
        return Image.new("L", (long_side, long_side))

    monkeypatch.setattr(sheet_reading, "MAX_PAGE_BYTES", 250_000)
    first, second = sheet_of(SheetPage()), sheet_of(SheetPage())
    for sheet in (first, second):
        sheet.memo[sheet_reading.PAGE_RENDER] = render

    sheet_reading.page_image(first, 400)
    assert sheet_reading.page_image(first, 400).mode == "L"
    sheet_reading.page_image(second, 400)
    sheet_reading.page_image(first, 400)

    assert drawn == [400, 400, 400]

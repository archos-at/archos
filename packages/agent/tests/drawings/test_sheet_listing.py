from __future__ import annotations

from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_listing
from agent.drawings.sheet_scale import Calibration


def test_the_overview_gives_a_region_its_own_scale_though_a_detail_lies_over_its_middle():
    page = SheetPage()
    page.line(100, 100, 400, 400)
    sheet = sheet_of(page)
    width, height = sheet.width_pt, sheet.height_pt
    whole = Calibration((0.0, 0.0, width, height), 0.0353, 100.0, "from the plan")
    detail = Calibration((width / 4, height / 4, 3 * width / 4, 3 * height / 4), 0.00706, 100.0, "from the detail")

    rows = [line for line in sheet_listing.overview(sheet, [whole, detail]).head if line.startswith("  region")]

    assert len(rows) == 2 and "from the plan" in rows[0] and "from the detail" in rows[1]

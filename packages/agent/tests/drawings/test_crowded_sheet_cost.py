"""What reading the walls of a crowded sheet costs: it may not grow with every line beside every other."""

from __future__ import annotations

import sys

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import dimension

from agent.drawings.sheet_walls import read_walls

METRES_PER_POINT = 0.0254 / 72 * 100
CALLS_A_LINE = 800


def _room() -> SheetPage:
    page = SheetPage()
    page.style(width=1.0)
    page.rect(100, 100, 600, 500)
    page.rect(108, 108, 584, 484)
    page.style(width=0.18)
    return page


def _finely_hatched() -> SheetPage:
    page = _room()
    for row in range(8):
        for step in range(200):
            page.line(120 + 2 * step, 120 + 40 * row, 140 + 2 * step, 140 + 40 * row)
    return page


def _full_of_dimensions() -> SheetPage:
    page = _room()
    for row in range(40):
        for column in range(10):
            start = (120.0 + 50 * column, 120.0 + 10 * row)
            dimension(page, start, (start[0] + 40, start[1]), "1,41", size=4)
    return page


def _calls(work) -> int:
    calls = 0

    def count(_frame, event, _argument) -> None:
        nonlocal calls
        calls += event in ("call", "c_call")

    sys.setprofile(count)
    try:
        work()
    finally:
        sys.setprofile(None)
    return calls


@pytest.mark.parametrize("draw", [_finely_hatched, _full_of_dimensions])
def test_a_crowded_sheet_costs_a_bounded_number_of_calls_a_line(draw):
    sheet = sheet_of(draw())

    calls = _calls(lambda: read_walls(sheet, METRES_PER_POINT, (400.0, 350.0)))

    assert calls / len(sheet.segments) < CALLS_A_LINE

"""A heavy plan (#2472): one pen for walls and symbols, curves as chords shorter than a merge, and more lines than
one read holds. Every symbol is found, tiles read exactly what one read would, and a part left unread is said."""

from __future__ import annotations

import math

import pytest
from agent_testing import sorting
from agent_testing.sheets import plan_sheet
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.drawings import sheet_count
from agent.drawings import sheet_probe
from agent.drawings import sheet_symbols
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request
from agent.tools.drawings.answer_records import count_record

PEN = 0.288
CHAIR_RADIUS = 6.0
CHORDS = 200
CHAIRS = [(80.0 + 70.0 * column, 120.0 + 90.0 * row) for row in range(6) for column in range(15)]


def _chair(page: SheetPage, centre: tuple[float, float]) -> None:
    turn = [2 * math.pi * step / CHORDS for step in range(CHORDS + 1)]
    for start, end in zip(turn, turn[1:], strict=False):
        page.line(
            centre[0] + CHAIR_RADIUS * math.cos(start),
            centre[1] + CHAIR_RADIUS * math.sin(start),
            centre[0] + CHAIR_RADIUS * math.cos(end),
            centre[1] + CHAIR_RADIUS * math.sin(end),
        )


def _heavy_page() -> SheetPage:
    page = SheetPage()
    page.style(width=PEN)
    for y in (60.0, 700.0):
        page.line(40.0, y, 1150.0, y)
    for x in (40.0, 1150.0):
        page.line(x, 60.0, x, 700.0)
    for centre in CHAIRS:
        _chair(page, centre)
    page.style(width=0.262)
    for x in (300.0, 600.0, 900.0):
        page.line(x, 750.0, x + 4.0, 750.0)
    return page


@pytest.fixture(scope="module")
def heavy() -> tuple[SheetPage, bytes]:
    page = _heavy_page()
    return page, build_sheet_pdf([page])


def _whole(sheet) -> tuple[float, float, float, float]:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _holds(boxes, point: tuple[float, float]) -> bool:
    return any(box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3] for box in boxes)


def test_the_fixture_is_the_heavy_plan_one_pen_and_chords_shorter_than_a_merge(heavy):
    page, _ = heavy
    chord = 2 * CHAIR_RADIUS * math.sin(math.pi / CHORDS)

    assert chord < sheet_probe.MERGE_PT
    assert len(sheet_of(page).segments) > len(CHAIRS) * CHORDS


def test_symbols_drawn_in_the_wall_pen_from_short_chords_are_every_one_found(heavy):
    page, _ = heavy
    sheet = sheet_of(page)

    grouped = sheet_symbols.groups_in(sheet, _whole(sheet))

    assert not grouped.unread
    assert all(_holds(grouped.boxes, page.shown(*centre)) for centre in CHAIRS)


def test_a_pen_that_draws_almost_nothing_is_not_taken_for_the_symbols_pen(heavy):
    page, _ = heavy

    assert sheet_symbols._thin(sheet_of(page)) == pytest.approx(PEN, abs=1e-3)


def test_reading_in_tiles_finds_exactly_what_one_read_finds(heavy, monkeypatch):
    page, _ = heavy
    monkeypatch.setattr(sheet_symbols, "READ_BUDGET_S", math.inf)
    once = sheet_symbols.groups_in(sheet_of(page), _whole(sheet_of(page)))
    monkeypatch.setattr(sheet_symbols, "LINES_PER_TILE", 700)
    sheet = sheet_of(page)

    tiled = sheet_symbols.groups_in(sheet, _whole(sheet))

    assert len(sheet.segments) > 10 * sheet_symbols.LINES_PER_TILE
    assert sorted(tiled.boxes) == sorted(once.boxes) and not tiled.unread


def test_a_count_that_could_not_read_part_of_the_sheet_says_where_and_never_claims_zero(heavy, monkeypatch):
    _, data = heavy
    sorting.install(monkeypatch, lambda n: ("chair", 0.9))
    monkeypatch.setattr(sheet_symbols, "READ_BUDGET_S", -1.0)
    sheet = plan_sheet(data)

    found = sheet_count.count(sheet, None, Request(page=1), what="chair", namer=sorting.namer("chair"))

    assert isinstance(found, Count) and found.total == 0 and found.unread and not found.read
    said = sheet_count.render_count(found)
    assert "Not looked at:" in said and "not a count of zero" in said and "was looked at on the sheet" not in said
    assert count_record(found)["unread"] == [list(box) for box in found.unread]


def test_a_count_cannot_say_it_read_the_sheet_while_part_of_it_was_left_unread():
    with pytest.raises(ValueError, match="cannot say it read"):
        Count(1, None, (), 0, read=True, unread=((0.5, 0.0, 0.5, 1.0),))

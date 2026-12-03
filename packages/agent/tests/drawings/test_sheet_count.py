from __future__ import annotations

import io
import random
import time

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import A1_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_count
from agent.drawings import symbol_views
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request

_QUARTER = 0.5523
LEAF_PT = 25.5


def _door(page: SheetPage, hinge: tuple[float, float], turn: int, mirrored: bool, reach: float = LEAF_PT) -> None:
    def at(u: float, v: float) -> tuple[float, float]:
        u = -u if mirrored else u
        for _ in range(turn):
            u, v = -v, u
        return hinge[0] + u, hinge[1] + v

    page.style(width=0.25)
    page.line(*at(0, 0), *at(-reach, 0))
    page.curve(at(-reach, 0), at(-reach, reach * _QUARTER), at(-reach * _QUARTER, reach), at(0, reach))
    page.style(width=0.5)
    page.line(*at(0, 0), *at(0, -40))
    page.line(*at(0, reach), *at(0, reach + 40))


def _doors(page: SheetPage, places: list[tuple[float, float]]) -> list[tuple[float, float]]:
    for number, hinge in enumerate(places):
        _door(page, hinge, number % 4, (number // 4) % 2 == 1)
    return places


def _box_around(page: SheetPage, hinge: tuple[float, float]) -> list[float]:
    width, height = page.shown_size()
    x, y = page.shown(*hinge)
    reach = LEAF_PT + 3
    return [(x - reach) / width, (y - reach) / height, 2 * reach / width, 2 * reach / height]


def _holds(box: tuple[float, float, float, float], page: SheetPage, hinge: tuple[float, float]) -> bool:
    x, y = page.shown_share(*hinge)
    slack = 0.002
    return box[0] - slack <= x <= box[0] + box[2] + slack and box[1] - slack <= y <= box[1] + box[3] + slack


@pytest.fixture(scope="module")
def sixteen() -> tuple[SheetPage, list[tuple[float, float]]]:
    page = SheetPage()
    places = _doors(page, [(100 + number * 60, 200 + (number % 3) * 150) for number in range(16)])
    _door(page, (300, 700), 0, False, reach=36)
    page.style(width=0.25)
    page.rect(500, 650, LEAF_PT, LEAF_PT)
    return page, places


class TestCountingByExample:
    def test_every_door_is_found_turned_by_quarters_and_mirrored_and_nothing_else(self, sixteen):
        page, places = sixteen
        sheet = sheet_of(page)

        found = sheet_count.count(sheet, _box_around(page, places[0]), Request())

        assert isinstance(found, Count) and found.total == 15 == len(found.boxes) and found.with_example == 16
        assert all(any(_holds(box, page, hinge) for box in found.boxes) for hinge in places[1:])
        assert not any(_holds(box, page, places[0]) for box in found.boxes)

    def test_the_count_is_the_same_every_run_and_in_reading_order(self, sixteen):
        page, places = sixteen
        sheet = sheet_of(page)

        first = sheet_count.count(sheet, _box_around(page, places[5]), Request())
        second = sheet_count.count(sheet_of(page), _box_around(page, places[5]), Request())

        assert first == second
        rows = [(round(box[1], 3), box[0]) for box in first.boxes]
        assert rows == sorted(rows)

    def test_any_one_of_them_as_the_example_finds_the_same_doors(self, sixteen):
        page, places = sixteen
        sheet = sheet_of(page)

        totals = {sheet_count.count(sheet, _box_around(page, hinge), Request()).total for hinge in places}

        assert totals == {15}

    def test_a_box_holding_no_symbol_is_counted_and_never_refused(self, sixteen):
        page, _ = sixteen

        found = sheet_count.count(sheet_of(page), [0.9, 0.05, 0.05, 0.05], Request())

        assert isinstance(found, Count) and found.total == 0 and not found.read
        assert sheet_count.render_count(found).startswith("count: 0 found, 0 more to check (the symbol pointed at")

    def test_the_rendered_count_lists_a_box_for_each(self, sixteen):
        page, places = sixteen

        text = sheet_count.render_count(sheet_count.count(sheet_of(page), _box_around(page, places[0]), Request()))

        assert text.startswith("count: 15 found, 0 more to check (the symbol pointed at") and "  15: [" in text
        assert "only symbols drawn exactly like the one pointed at were counted" in text
        assert not any(word in text for word in ("decision model", "linework", " p 0."))


def test_a_dense_sheet_is_counted_whole_and_fast():
    rng = random.Random(20261202)
    page = SheetPage(media_box=(0.0, 0.0, *A1_LANDSCAPE))
    places = [(60 + (number % 12) * 190, 100 + (number // 12) * 300) for number in range(60)]
    page.style(width=0.35)
    for _ in range(30_000):
        x, y = rng.uniform(0, 2300), rng.uniform(0, 1600)
        length = rng.choice([LEAF_PT, LEAF_PT, 10.0, 40.0, rng.uniform(1, 60)])
        end = (x + length, y) if rng.random() < 0.5 else (x, y + length)
        if any(abs(px - hx) < 80 and abs(py - hy) < 80 for hx, hy in places for px, py in ((x, y), end)):
            continue
        page.line(x, y, *end)
    _doors(page, places)
    sheet = sheet_of(page)

    started = time.process_time()
    found = sheet_count.count(sheet, _box_around(page, places[0]), Request())

    assert time.process_time() - started < 3.0
    assert found.total == 59 and found.with_example == 60


def test_every_group_is_shown_to_the_model_as_square_tiles_however_thin_small_or_at_the_edge(sixteen):
    from PIL import Image

    page, places = sixteen
    sheet = sheet_of(page)
    x, y = page.shown(*places[0])
    boxes = [(x - 2, y - 2, x + 2, y + 2), (x - 0.3, y - 20, x + 0.3, y + 20), (0.0, 0.0, 3.0, 3.0)]
    board = Image.open(io.BytesIO(symbol_views.closeups_png(sheet, boxes)))

    assert board.size == (3 * (symbol_views.TILE_PX + symbol_views.GAP_PX), symbol_views.TILE_PX + symbol_views.GAP_PX)
    assert board.convert("RGB").getpixel((2 * (symbol_views.TILE_PX + symbol_views.GAP_PX) + 1, 1)) == (255, 255, 255)

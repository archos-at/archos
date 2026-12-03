from __future__ import annotations

import random
import time

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import A1_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_count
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
    page.style(width=0.18)
    for _ in range(30_000):
        x, y = rng.uniform(0, 2300), rng.uniform(0, 1600)
        if any(abs(x - hx) < 80 and abs(y - hy) < 80 for hx, hy in places):
            continue
        length = rng.choice([LEAF_PT, LEAF_PT, 10.0, 40.0, rng.uniform(1, 60)])
        page.line(x, y, x + length, y) if rng.random() < 0.5 else page.line(x, y, x, y + length)
    _doors(page, places)
    sheet = sheet_of(page)

    started = time.perf_counter()
    found = sheet_count.count(sheet, _box_around(page, places[0]), Request())

    assert time.perf_counter() - started < 3.0
    assert found.total == 59 and found.with_example == 60


def test_every_symbol_is_shown_to_the_model_as_one_square_size_however_thin_or_small(sixteen):
    import io

    from PIL import Image

    from agent.drawings import symbol_look

    page, places = sixteen
    sheet = sheet_of(page)
    x, y = page.shown(*places[0])
    small = symbol_look.crop_png(sheet, (x - 2, y - 2, x + 2, y + 2), 1600)
    thin = symbol_look.crop_png(sheet, (x - 0.3, y - 20, x + 0.3, y + 20), 1600)
    at_the_edge = symbol_look.crop_png(sheet, (0.0, 0.0, 3.0, 3.0), 1600)
    sizes = {Image.open(io.BytesIO(png)).size for png in (small, thin, at_the_edge)}
    assert sizes == {(symbol_look.CROP_PX, symbol_look.CROP_PX)}
    assert Image.open(io.BytesIO(at_the_edge)).convert("RGB").getpixel((1, 1)) == (255, 255, 255)


class TestWhatTheWordsName:
    def _looked(self, same: float | None, kind: str = "nothing", kind_sure: float = 0.0, **others: float):
        from agent.drawings.symbol_look import Looked

        kinds = tuple(sorted({kind: kind_sure, **others}.items(), key=lambda pair: -pair[1]))
        return Looked((0.0, 0.0, 1.0, 1.0), same, kind, kind_sure, kinds)

    def test_a_place_named_the_kind_the_words_mean_counts_on_a_middling_yes(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.5, "wc", 0.65)], [], "wc")
        assert len(sure) == 1 and not unsure

    def test_a_place_named_that_kind_counts_even_on_a_weak_yes(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.2, "wc", 0.6)], [], "wc")
        assert len(sure) == 1 and not unsure

    def test_a_place_surely_named_another_kind_is_never_counted_and_needs_a_clear_yes_to_be_checked(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.9, "wc", 0.6)], [], "door")
        assert not sure and len(unsure) == 1

    def test_a_toilet_named_confidently_drops_out_of_a_door_count_on_a_middling_yes(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.5, "wc", 0.7)], [], "door")
        assert not sure and not unsure

    def test_a_place_named_another_kind_only_weakly_counts_on_a_clear_yes_when_its_kind_answer_allows_it(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.9, "wc", 0.3, door=0.25)], [], "door")
        assert len(sure) == 1 and not unsure

    def test_a_basin_with_a_clear_yes_but_no_share_of_the_kind_named_stays_to_check(self):
        basin = self._looked(0.85, "basin", 0.45, nothing=0.35, door=0.05)

        sure, unsure = sheet_count._sorted_out([basin], [], "door")

        assert not sure and len(unsure) == 1

    def test_without_a_named_kind_the_yes_alone_decides(self):
        sure, unsure = sheet_count._sorted_out([self._looked(0.9, "wc", 0.9)], [], None)
        assert len(sure) == 1 and not unsure

    def test_a_place_the_model_never_answered_is_to_check_and_never_dropped(self):
        sure, unsure = sheet_count._sorted_out([self._looked(None)], [], "door")
        assert not sure and len(unsure) == 1

    def test_a_place_the_model_never_answered_that_the_example_matches_is_counted(self):
        place = self._looked(None)

        sure, unsure = sheet_count._sorted_out([place], [place.box], None)

        assert len(sure) == 1 and not unsure

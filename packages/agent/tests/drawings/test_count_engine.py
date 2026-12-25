from __future__ import annotations

import functools
import time

import pytest
from agent_testing import sorting
from agent_testing.sheets import plan_sheet
from agent_testing.sheets import scanned
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.drawing_sheets import NumberedPlan
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common import decisions
from agent.drawings import sheet_count
from agent.drawings import sheet_kinds
from agent.drawings import symbol_candidates
from agent.drawings import symbol_groups
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request

PLAN = NumberedPlan()
PLAN_PDF = build_sheet_pdf([PLAN.page])


@functools.cache
def _scan() -> bytes:
    return scanned(PLAN_PDF)


def _whole(sheet) -> tuple[float, float, float, float]:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _groups(sheet) -> list:
    return symbol_groups.groups(sheet, symbol_candidates.candidates(sheet, _whole(sheet)))


def _places(groups: list, numbers: range | list[int]) -> int:
    return sum(len(groups[number].members) for number in numbers if number < len(groups))


DOORS = sorting.namer("door", "window", "wc")


class TestCountingInWords:
    def test_groups_sorted_clearly_into_the_kind_are_counted_and_the_unclear_ones_are_to_check(self, monkeypatch):
        fake = sorting.install(monkeypatch, lambda n: (("door", 0.9), ("door", 0.5), ("window", 0.9))[n % 3])
        sheet = plan_sheet(PLAN_PDF)
        groups = _groups(sheet)

        found = sheet_count.count(sheet, None, Request(page=1), what="door", namer=DOORS)

        assert isinstance(found, Count) and found.read and found.looked_for == "door"
        assert found.total == _places(groups, range(0, len(groups), 3))
        assert len(found.unsure) == _places(groups, range(1, len(groups), 3)) and found.not_looked_at == 0
        assert fake.slots.count(sheet_kinds.SORT_SLOT) == 1

    def test_the_words_are_matched_to_the_kind_the_sheet_names_in_its_own_language(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: ("tür", 0.9), means={"doors": frozenset({"tür"})})
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="doors", namer=sorting.namer("tür", "fenster"))

        assert found.looked_for == "doors" and found.total == _places(_groups(sheet), range(len(_groups(sheet))))

    def test_groups_not_answered_are_to_check_and_said_so(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: None if n < 2 else ("door", 0.9))
        sheet = plan_sheet(PLAN_PDF)
        groups = _groups(sheet)

        found = sheet_count.count(sheet, None, Request(page=1), what="door", namer=DOORS)

        assert found.not_looked_at == len(found.unsure) == _places(groups, [0, 1])
        assert f"{found.not_looked_at} place(s) could not be looked at in time" in sheet_count.render_count(found)

    def test_the_count_passes_its_budget_to_the_model(self, monkeypatch):
        fake = sorting.install(monkeypatch, lambda n: ("door", 0.9))
        before = time.monotonic()

        sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), what="door", namer=DOORS)

        assert fake.deadlines and all(
            before < deadline <= time.monotonic() + sheet_count.BUDGET_S for deadline in fake.deadlines
        )

    def test_without_any_answer_a_count_in_words_gives_no_number_rather_than_zero(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: None)

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), what="door", namer=DOORS)

        assert isinstance(found, NoNumber) and "not a count of zero" in found.reason
        assert sheet_count.render_count(found).startswith("No count: the places on the sheet could not be looked at")

    def test_only_kinds_a_person_counts_are_offered_never_drawing_marks_or_nothing(self, monkeypatch):
        said = (("door", 0.9), ("dimension tick", 0.9), (sheet_count.NOTHING, 0.9))
        sorting.install(monkeypatch, lambda n: said[n % 3])

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), namer=DOORS)

        assert {suggestion.kind for suggestion in found.suggestions} == {"door"}

    def test_words_name_what_and_a_point_marks_one_of_them_as_the_example(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: ("wc", 0.9))

        found = sheet_count.count(
            plan_sheet(PLAN_PDF), None, Request(page=1), at=PLAN.wc_places[0], what="wc", namer=DOORS
        )

        assert found.looked_for == "wc" and found.example is not None and not found.example_in_legend
        assert found.with_example == found.total + 1
        assert "The symbol pointed at is one more" in sheet_count.render_count(found)

    def test_a_tap_on_empty_paper_counts_nothing_and_offers_what_is_there(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: ("door", 0.9))

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), at=(0.98, 0.98), namer=DOORS)

        assert isinstance(found, Count) and found.example is None and found.total == 0 and found.boxes == ()
        assert found.suggestions and found.suggestions[0].kind == "door"


class TestPointingWithoutWords:
    def test_a_symbol_sorted_under_nothing_to_count_counts_only_what_is_drawn_like_it(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: (sheet_count.NOTHING, 0.9))

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), at=PLAN.wc_places[0], namer=DOORS)

        assert found.symbol is None and found.unsure == () and not found.read
        assert found.with_example == len(PLAN.wc_places)

    def test_a_symbol_the_model_did_not_answer_for_still_counts_its_twins(self, monkeypatch):
        sheet = plan_sheet(PLAN_PDF)
        groups = symbol_groups.groups(sheet, symbol_candidates.places(sheet, _whole(sheet)).boxes)
        exemplar = symbol_candidates.exemplar_at(sheet, sheet.point(PLAN.wc_places[0]))
        home = groups.index(symbol_groups.home_of(sheet, groups, exemplar))
        sorting.install(monkeypatch, lambda n: None if n == home else ("door", 0.9))

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), at=PLAN.wc_places[0], namer=DOORS)

        assert found.with_example == len(PLAN.wc_places) and found.unsure == () and found.not_looked_at == 0


class TestWhatIsAPlace:
    def test_one_symbol_drawn_as_nested_outlines_is_one_place(self):
        page = SheetPage()
        page.style(width=0.25)
        for x in (100, 200, 300):
            page.rect(x, 400, 30, 20)
            page.rect(x + 3, 403, 24, 14)
        sheet = sheet_of(page)

        found = symbol_candidates.candidates(sheet, _whole(sheet))

        assert len(found) == 3

    def test_a_tap_in_the_empty_middle_of_a_symbol_against_a_wall_picks_that_symbol(self):
        page = SheetPage()
        page.style(width=1.0)
        page.line(60, 430, 400, 430)
        page.style(width=0.25)
        for x in (100, 200, 300):
            page.rect(x, 400, 40, 30)
            page.rect(x + 32, 413, 3, 2)
        sheet = sheet_of(page)
        middle = [box for box in symbol_candidates.candidates(sheet, _whole(sheet)) if box[0] < 150][0]

        found = symbol_candidates.exemplar_at(sheet, ((middle[0] + middle[2]) / 2 - 8, (middle[1] + middle[3]) / 2))

        assert found is not None and found[0] <= middle[0] + 1 and found[2] >= middle[2] - 1

    def test_a_legend_column_of_samples_with_their_text_is_never_a_place(self):
        page = SheetPage()
        page.style(width=0.25)
        for x in (100, 200, 300):
            page.rect(x, 400, 12, 12)
        for number, y in enumerate((600, 580, 560)):
            page.rect(700, y, 12, 12)
            page.line(700, y, 712, y + 12 + number)
            page.text(718, y + 3, f"Sample number {number} described")
        sheet = sheet_of(page)

        found = symbol_candidates.candidates(sheet, _whole(sheet))

        assert len(found) == 3 and all(box[0] < 400 for box in found)

    def test_on_a_scan_lines_of_text_are_not_places_and_the_symbols_are(self):
        sheet = plan_sheet(_scan())
        legend = PLAN.page.shown(560.0, 790.0)

        found = symbol_candidates.candidates(sheet, _whole(sheet))

        assert sheet.scan and not any(box[1] < legend[1] + 70 and box[0] > legend[0] - 5 for box in found)
        wcs = [sheet.point(place) for place in PLAN.wc_places]
        assert all(any(b[0] <= x <= b[2] and b[1] <= y <= b[3] for b in found) for x, y in wcs)

    def test_a_cap_that_bites_is_said_and_never_silently_prefers_large_symbols(self, monkeypatch):
        sorting.install(monkeypatch, lambda n: ("door", 0.9))
        monkeypatch.setattr(symbol_candidates, "MAX_CANDIDATES", 4)
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="door", namer=DOORS)

        assert found.total == 4 and found.left_out > 0
        assert f"{found.left_out} were not looked at" in sheet_count.render_count(found)


def test_the_ticks_of_a_dimension_chain_are_never_places_to_count():
    page = SheetPage()
    page.style(width=0.25)
    for x in (100, 200, 300):
        page.rect(x, 400, 30, 20)
    page.style(width=0.2)
    page.line(100.0, 600.0, 400.0, 600.0)
    for x in (100.0, 250.0, 400.0):
        page.line(x - 3.4, 596.6, x + 3.4, 603.4)
        page.line(x, 595.75, x, 604.25)
    page.text(165.0, 603.5, "5,29", size=7)
    page.text(315.0, 603.5, "5,29", size=7)
    sheet = sheet_of(page)

    found = symbol_candidates.candidates(sheet, _whole(sheet))

    assert len(found) == 3 and all(box[1] < 500 for box in found)


def test_door_swings_touching_their_walls_are_places_where_walls_carry_most_of_the_ink():
    page = SheetPage()
    page.style(width=0.6)
    for y in (300.0, 307.0):
        page.line(100.0, y, 700.0, y)
    for x in (180.0, 380.0, 580.0):
        page.line(x, 300.0, x, 307.0)
        page.line(x + 30.0, 300.0, x + 30.0, 307.0)
    for y in (200.0, 210.0, 220.0, 230.0, 240.0, 250.0):
        page.line(100.0, y, 700.0, y)
    page.style(width=0.3)
    for x in (180.0, 380.0, 580.0):
        page.line(x, 300.0, x, 270.0)
        page.line(x, 270.0, x + 30.0, 300.0)
    sheet = sheet_of(page)

    found = symbol_candidates.candidates(sheet, _whole(sheet))

    assert len(found) == 3 and all(box[2] - box[0] == pytest.approx(30.0) == box[3] - box[1] for box in found)


def test_a_place_the_model_sees_as_the_legend_sample_is_not_counted_with_the_ones_on_the_plan(monkeypatch):
    page = SheetPage()
    page.style(width=0.25)
    for x, y in ((100, 400), (200, 400), (300, 400), (400, 400), (700, 600)):
        page.rect(x, y, 12, 16)
        page.line(x + 2, y + 8, x + 10, y + 8)
    page.text(722, 604, "Socket outlet 230 V", size=7)
    sheet = sheet_of(page)
    fake = sorting.install(monkeypatch, lambda n: ("socket", 0.9), samples=frozenset({0}))

    found = sheet_count.count(sheet, None, Request(page=1), what="socket", namer=sorting.namer("socket"))

    assert isinstance(found, Count) and found.total == 4 and found.unsure == ()
    assert all(box[0] < 0.5 for box in found.boxes) and sheet_kinds.SAMPLE_SLOT in fake.slots
    assert found.samples == 1
    assert "What this count can miss, to say with the number: 1 legend sample(s), left out;" in (
        sheet_count.render_count(found)
    )


def test_a_word_with_quotation_marks_is_offered_to_the_model_once(monkeypatch):
    fake = sorting.install(monkeypatch, lambda n: ("panel marked 'BMA'", 0.9))
    asked: list[dict] = []
    many = fake.many

    def recording(states, questions, **kwargs):
        if kwargs["slot"] == sheet_kinds.SORT_SLOT:
            asked.append(questions["kind"])
        return many(states, questions, **kwargs)

    monkeypatch.setattr(decisions, "decide_many_blocking", recording)

    found = sheet_count.count(
        plan_sheet(PLAN_PDF), None, Request(page=1), what='panel marked "BMA"', namer=sorting.namer("door")
    )

    assert isinstance(found, Count) and found.total > 0 and found.looked_for == "panel marked 'BMA'"
    assert not any('"BMA"' in str(question) for question in asked)


def test_places_are_asked_about_the_legend_up_to_a_bound_the_lonely_ones_first_and_the_rest_are_said(monkeypatch):
    monkeypatch.setattr(sheet_kinds, "MAX_SAMPLES_ASKED", 2)
    page = SheetPage()
    page.style(width=0.25)
    for x, y in ((100, 400), (120, 400), (140, 400), (160, 400), (700, 600)):
        page.rect(x, y, 12, 16)
        page.line(x + 2, y + 8, x + 10, y + 8)
    sorting.install(monkeypatch, lambda n: ("socket", 0.9), samples=frozenset({0}))

    found = sheet_count.count(sheet_of(page), None, Request(page=1), what="socket", namer=sorting.namer("socket"))

    assert isinstance(found, Count) and found.samples == 1 and found.total == 4 and found.unchecked == 3
    assert all(box[0] < 0.5 for box in found.boxes)
    assert "3 place(s) were not checked for being a legend sample" in sheet_count.render_count(found)


def test_every_count_says_what_it_can_miss_and_a_count_by_example_alone_misses_what_is_drawn_otherwise():
    sorted_ = Count(1, None, ((0.1, 0.1, 0.01, 0.01),), 1, looked_for="door", read=True, left_out=3)
    by_example = Count(1, (0.1, 0.1, 0.01, 0.01), (), 0, read=False)

    said = sheet_count.render_count(sorted_).splitlines()[-1]
    assert said == (
        "What this count can miss, to say with the number: a symbol drawn at another size or turned, which may be "
        "sorted with another kind; symbols lying on top of each other, counted once; 3 symbol(s) not looked at."
    )
    assert "every symbol not drawn exactly like the one pointed at" in sheet_count.render_count(by_example)

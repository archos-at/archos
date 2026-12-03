from __future__ import annotations

import functools
import time
from typing import Any

import pytest
from agent_testing.sheets import plan_sheet
from agent_testing.sheets import scanned
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.drawing_sheets import NumberedPlan
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common import decisions
from agent.common.decisions import Decision
from agent.drawings import sheet_count
from agent.drawings import symbol_candidates
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request

PLAN = NumberedPlan()
PLAN_PDF = build_sheet_pdf([PLAN.page])


@functools.cache
def _scan() -> bytes:
    return scanned(PLAN_PDF)


def _answer(same: float, kind: str, sure: float = 0.9) -> Decision:
    return Decision(
        answers={
            "same": {"type": "noul", "noul": same},
            "kind": {"type": "choice", "choice": kind, "probabilities": {kind: sure}},
        }
    )


class _Model:
    def __init__(self, answer_of: Any) -> None:
        self.answer_of = answer_of
        self.looked = 0
        self.slots: list[str] = []
        self.deadlines: list[float | None] = []

    def many(self, states: list, questions: dict, *, slot: str, deadline: float | None = None, **_: Any) -> list:
        self.slots.append(slot)
        self.deadlines.append(deadline)
        answers = [self.answer_of(self.looked + number) for number in range(len(states))]
        self.looked += len(states)
        return answers

    def one(self, state: Any, questions: dict, *, slot: str, **_: Any) -> Decision | None:
        self.slots.append(slot)
        return None


@pytest.fixture
def model(monkeypatch) -> Any:
    def install(answer_of: Any) -> _Model:
        fake = _Model(answer_of)
        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        monkeypatch.setattr(decisions, "decide_many_blocking", fake.many)
        monkeypatch.setattr(decisions, "decide_blocking", fake.one)
        return fake

    return install


def _whole(sheet) -> tuple[float, float, float, float]:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


class TestCountingInWords:
    def test_a_kind_id_from_the_suggestions_is_counted_without_asking_what_the_words_mean(self, model):
        fake = model(lambda n: _answer(0.9, "door") if n % 2 == 0 else _answer(0.1, "nothing", 0.8))
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="door")

        looked_at = len(symbol_candidates.candidates(sheet, _whole(sheet)))
        assert isinstance(found, Count) and found.read and found.looked_for == "door"
        assert found.total == len(range(0, looked_at, 2)) and found.unsure == ()
        assert "count:kind" not in fake.slots and fake.slots.count("count:look") == 1
        assert found.suggestions == (sheet_count.Suggestion("door", found.total),)

    def test_places_the_model_did_not_answer_are_to_check_and_said_so(self, model):
        model(lambda n: None if n < 3 else _answer(0.9, "door"))
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="door")

        looked_at = len(symbol_candidates.candidates(sheet, _whole(sheet)))
        assert found.total == looked_at - 3 and len(found.unsure) == 3 and found.not_looked_at == 3
        assert "3 place(s) could not be looked at in time" in sheet_count.render_count(found)

    def test_the_count_passes_its_budget_to_the_model_and_leaves_what_was_cut_to_check(self, model):
        fake = model(lambda n: _answer(0.9, "door") if n < 5 else None)
        before = time.monotonic()

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), what="door")

        assert fake.deadlines and all(
            before < deadline <= time.monotonic() + sheet_count.BUDGET_S for deadline in fake.deadlines
        )
        assert found.total == 5 and found.not_looked_at == len(found.unsure) > 0

    def test_without_any_answer_a_count_in_words_gives_no_number_rather_than_zero(self, model):
        model(lambda n: None)

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), what="door")

        assert isinstance(found, NoNumber) and "not a count of zero" in found.reason
        assert sheet_count.render_count(found).startswith("No count: the places on the sheet could not be looked at")

    def test_text_marks_and_other_are_never_offered_to_count(self, model):
        kinds = ("text", "mark", "other", "nothing", "wc")
        model(lambda n: _answer(0.0, kinds[n % len(kinds)]))

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1))

        assert {suggestion.kind for suggestion in found.suggestions} == {"wc"}

    def test_words_name_what_and_a_point_marks_one_of_them_as_the_example(self, model):
        model(lambda n: _answer(0.9, "wc"))
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), at=PLAN.wc_places[0], what="wc")

        assert found.looked_for == "wc" and found.example is not None and not found.example_in_legend
        assert found.with_example == found.total + 1
        assert "The symbol pointed at is one more" in sheet_count.render_count(found)

    def test_a_tap_on_empty_paper_counts_nothing_and_offers_what_is_there(self, model):
        model(lambda n: _answer(0.0, "door"))

        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), at=(0.98, 0.98))

        assert isinstance(found, Count) and found.example is None and found.total == 0 and found.boxes == ()
        assert found.suggestions and found.suggestions[0].kind == "door"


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

    def test_a_cap_that_bites_is_said_and_never_silently_prefers_large_symbols(self, monkeypatch, model):
        model(lambda n: _answer(0.9, "door"))
        monkeypatch.setattr(symbol_candidates, "MAX_CANDIDATES", 4)
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="door")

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


def test_places_drawn_like_a_sure_one_are_counted_and_the_legend_sample_is_not(model):
    page = SheetPage()
    page.style(width=0.25)
    for x, y in ((100, 400), (200, 400), (300, 400), (400, 400), (700, 600)):
        page.rect(x, y, 12, 16)
        page.line(x + 2, y + 8, x + 10, y + 8)
    page.text(722, 604, "Socket outlet 230 V", size=7)
    sheet = sheet_of(page)
    model(lambda n: _answer(0.9 if n == 0 else 0.5, "socket"))

    found = sheet_count.count(sheet, None, Request(page=1), what="socket")

    assert isinstance(found, Count) and found.total == 4 and found.unsure == ()
    assert all(box[0] < 0.5 for box in found.boxes)

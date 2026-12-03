from __future__ import annotations

import functools
import re
from collections import Counter
from typing import Any

import pytest
from agent_testing.sheets import plan_sheet
from agent_testing.sheets import scanned
from knowledge_layer_testing.drawing_sheets import NumberedPlan
from knowledge_layer_testing.drawing_sheets import legend_name
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common import decisions
from agent.common.decisions import Decision
from agent.drawings import sheet_count
from agent.drawings import sheet_reading
from agent.drawings import sheet_rooms
from agent.drawings import symbol_candidates
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_rooms import RoomsFound
from agent.drawings.sheet_scale import Calibration
from agent.drawings.sheet_types import Sheet

PLAN = NumberedPlan()
PLAN_PDF = build_sheet_pdf([PLAN.page])
WC_AT = PLAN.wc_places[0]
DOORS_AREA = PLAN.share_box(0.4, 3.0, 12.0, 9.0)


@functools.cache
def _scan() -> bytes:
    return scanned(PLAN_PDF)


def _guided(questions: dict[str, dict], key: str) -> str:
    return re.search("«(.*?)»", questions[key]["instructions"]).group(1)


class _Reader:
    """Answers as a person reading these pages would: a number below 20 names a room, its legend line says what."""

    def __init__(self) -> None:
        self.calls = 0

    def __call__(self, state: Any, questions: dict[str, dict], **_: Any) -> Decision:
        self.calls += 1
        answers: dict[str, dict] = {}
        for key, question in questions.items():
            if key.startswith("label"):
                text = _guided(questions, key)
                answers[key] = {"type": "noul", "noul": 0.9 if text.isdigit() and int(text) < 20 else 0.1}
            elif key.startswith("means"):
                text = _guided(questions, key)
                lines = [k for k, line in question["criteria"].items() if re.match(rf"{re.escape(text)}\. ", line)]
                answers[key] = {
                    "type": "choice",
                    "choice": (lines or ["none"])[0],
                    "probabilities": {k: 0.9 for k in lines},
                }
            elif key.startswith("space"):
                answers[key] = {"type": "noul", "noul": 0.1}
        return Decision(answers=answers, model="reader")


@pytest.fixture
def reader(monkeypatch) -> _Reader:
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    answering = _Reader()
    monkeypatch.setattr(decisions, "decide_blocking", answering)
    return answering


def _request(sheet: Sheet, page: int = 1) -> Request:
    metres = PLAN.metres_per_point
    whole = (0.0, 0.0, sheet.width_pt, sheet.height_pt)
    return Request(page=page, calibrations=(Calibration(whole, metres, 1 / metres, "a person's calibration"),))


def _rooms(plan: NumberedPlan = PLAN) -> RoomsFound:
    sheet = plan_sheet(build_sheet_pdf([plan.page]))
    found = sheet_rooms.detect_rooms(sheet, _request(sheet))
    assert isinstance(found, RoomsFound)
    return found


class TestRoomsOfTheNumberedPlan:
    def test_every_numbered_room_is_named_from_the_legend_and_measured_from_its_walls(self, reader):
        found = _rooms()

        names = [room.name for room in found.rooms]
        assert found.read and len(found.rooms) == len(PLAN.rooms) and all(room.outlined for room in found.rooms)
        assert Counter(names) == Counter(legend_name(room.label) for room in PLAN.rooms)
        assert names.count("Zimmer / Room") == 2
        assert {"WC Damen / Women's Restroom", "WC Herren / Men's Restroom", "Duschen / Showers"} <= set(names)
        total = sum(room.area_m2 for room in PLAN.rooms)
        assert sum(room.answer.value for room in found.rooms) == pytest.approx(total, abs=0.5)

    def test_no_wall_fill_hatch_door_pocket_or_dimension_is_listed_as_a_room(self, reader):
        found = _rooms()

        drawn = sorted(room.area_m2 for room in PLAN.rooms)
        assert sorted(room.answer.value for room in found.rooms) == pytest.approx(drawn, abs=0.05)
        assert all(room.label for room in found.rooms) and "90" not in {room.label for room in found.rooms}

    def test_the_whole_page_is_read_once_and_kept_for_the_version(self, reader):
        sheet = plan_sheet(PLAN_PDF)

        sheet_rooms.detect_rooms(sheet, _request(sheet))
        sheet_rooms.detect_rooms(sheet, _request(sheet))

        assert reader.calls == 1

    def test_a_legend_in_two_languages_names_the_rooms(self, reader):
        names = {room.name for room in _rooms().rooms}

        assert {"Küche / Kitchen", "Wäschelager / Linen Storage"} <= names

    def test_without_the_decision_model_the_closed_rooms_are_still_measured(self):
        found = _rooms()

        assert not found.read and found.rooms and all(room.outlined for room in found.rooms)
        assert "decision model" in sheet_rooms.render_rooms(found)


def test_two_rooms_the_reading_names_but_whose_walls_do_not_part_them_are_listed_unmeasured(reader):
    found = _rooms(NumberedPlan(closed=False))

    unclosed = [(room.name, room.outlined) for room in found.rooms if not room.outlined]
    assert unclosed == [("Büro / Office", False), ("Bad / Bathroom", False)]
    assert len(found.rooms) == len(PLAN.rooms)
    assert "seen on the sheet, area not measured" in sheet_rooms.render_rooms(found)


class TestLegendLines:
    def test_two_legend_columns_on_one_printed_line_become_two_entries(self):
        lines = sheet_reading.sheet_lines(plan_sheet(PLAN_PDF), {"6", "13"})

        assert any(line.startswith("6. ") and "13." not in line for line in lines)
        assert any(line.startswith("13. ") for line in lines)


def _looked(same_of: Any) -> Any:
    def answer(states: list, questions: dict[str, dict], **_: Any) -> list[Decision]:
        return [
            Decision(
                answers={
                    "same": {"type": "noul", "noul": same_of(number)},
                    "kind": {"type": "choice", "choice": "door", "probabilities": {"door": 0.9}},
                }
            )
            for number in range(len(states))
        ]

    return answer


class TestCountingOnThePlan:
    def test_a_wc_pointed_at_is_found_six_times_by_its_linework_alone(self):
        found = sheet_count.count(plan_sheet(PLAN_PDF), None, Request(page=1), at=WC_AT)

        assert (
            isinstance(found, Count)
            and found.with_example == len(PLAN.wc_places) == 6
            and found.within == (0.0, 0.0, 1.0, 1.0)
        )

    def test_what_the_model_is_sure_of_and_its_twins_are_counted_and_the_other_doubts_are_listed_apart(
        self, monkeypatch
    ):
        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        monkeypatch.setattr(decisions, "decide_blocking", lambda *_, **__: None)
        monkeypatch.setattr(decisions, "decide_many_blocking", _looked(lambda n: (0.9, 0.5, 0.1)[n % 3]))
        sheet = plan_sheet(PLAN_PDF)

        found = sheet_count.count(sheet, None, Request(page=1), what="doors")

        looked_at = len(symbol_candidates.candidates(sheet, (0, 0, sheet.width_pt, sheet.height_pt)))
        assert found.read and found.looked_for == "doors" and found.example is None
        sure, doubted = len(range(0, looked_at, 3)), len(range(1, looked_at, 3))
        assert found.total > sure and found.unsure and found.total + len(found.unsure) == sure + doubted
        assert found.suggestions[0].kind == "door"
        assert "more to check («doors», page 1" in sheet_count.render_count(found)

    def test_a_box_without_a_symbol_named_offers_what_it_holds_to_count(self, monkeypatch):
        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        monkeypatch.setattr(decisions, "decide_many_blocking", _looked(lambda n: 0.0))

        found = sheet_count.count(plan_sheet(PLAN_PDF), DOORS_AREA, Request(page=1))

        assert found.total == 0 and found.suggestions and found.suggestions[0].kind == "door"
        assert "Also seen here, to count next (pass the word as `what`): door (" in sheet_count.render_count(found)


class TestCountingOnAScan:
    def test_a_scan_has_symbols_to_look_at_though_it_has_no_linework(self):
        sheet = plan_sheet(_scan())

        assert (
            sheet.scan
            and not len(sheet.segments)
            and not sheet.figures
            and symbol_candidates.candidates(sheet, (0, 0, sheet.width_pt, sheet.height_pt))
        )

    def test_a_thing_named_on_a_scan_is_counted_from_the_image(self, monkeypatch):
        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        monkeypatch.setattr(decisions, "decide_many_blocking", _looked(lambda n: 0.9 if n < 4 else 0.0))

        found = sheet_count.count(plan_sheet(_scan()), None, Request(page=1), what="armchairs")

        assert isinstance(found, Count) and found.read and found.total == 4 and found.unsure == ()

    def test_a_symbol_pointed_at_on_a_scan_is_never_refused(self):
        found = sheet_count.count(plan_sheet(_scan()), None, Request(page=1), at=WC_AT)

        assert isinstance(found, Count) and found.example is not None and found.total == 0


class TestALegendEntryOnSeveralLines:
    LINES = ("4. Duschen", "4. Showers", "8. WC Herren", "8. Men's Restroom", "10. Lager", "Maßstab 1:100")
    KEYS = {"4", "8", "10", "Duschen"}

    def test_one_line_of_an_entry_brings_the_entry_whole_without_its_number(self):
        from agent.drawings.sheet_reading import whole_entries

        assert whole_entries(("8. WC Herren",), self.LINES, self.KEYS) == ("WC Herren", "Men's Restroom")

    def test_a_printed_name_that_points_to_a_numbered_entry_gets_the_same_name(self):
        from agent.drawings.sheet_reading import whole_entries

        assert whole_entries(("4. Showers",), self.LINES, self.KEYS) == ("Duschen", "Showers")

    def test_a_line_without_a_label_stays_as_it_is(self):
        from agent.drawings.sheet_reading import whole_entries

        assert whole_entries(("Maßstab 1:100",), self.LINES, self.KEYS) == ("Maßstab 1:100",)

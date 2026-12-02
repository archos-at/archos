from __future__ import annotations

from dataclasses import replace

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.drawing_sheets import FloorSheet

from agent.drawings import room_match
from agent.drawings.room_areas import with_measured_areas
from agent.drawings.room_schedule import ScheduleRow
from agent.drawings.room_stamps import MeasuredArea
from agent.drawings.room_stamps import plan_rooms


def _row(area: float | None) -> ScheduleRow:
    return ScheduleRow(1, None, None, "0.05", "Hall", area, None if area is None else f"{area}", None)


@pytest.fixture(scope="module")
def hall():
    drawn = FloorSheet()
    drawn.page.text(*drawn.at(4.5, 5.2), "0.05 Hall", size=9)
    sheet = sheet_of(drawn.page)
    rooms = with_measured_areas(sheet, plan_rooms(sheet, 1), 1)
    return next(room for room in rooms if room.number == "0.05")


def test_a_stamp_without_an_area_takes_the_measured_area_of_the_room_it_sits_in(hall) -> None:
    assert hall.area is None and hall.measured is not None
    assert hall.measured.low <= 18.0 <= hall.measured.high
    assert hall.measured.provenance == "vector_estimated" and hall.measured.scale_ratio == pytest.approx(100, rel=1e-3)


def test_a_printed_area_is_never_replaced_by_a_measured_one() -> None:
    drawn = FloorSheet()
    sheet = sheet_of(drawn.page)

    rooms = with_measured_areas(sheet, plan_rooms(sheet, 1), 1)

    assert all(room.measured is None for room in rooms if room.area is not None)


def test_a_measured_area_at_an_estimated_scale_is_shown_but_decides_nothing(hall) -> None:
    pair = room_match.compare_pair(hall, _row(18.0), "number")

    assert pair.checks["area"] == "undecided" and pair.area_difference == pytest.approx(0.0, abs=0.01)


@pytest.mark.parametrize(("schedule", "check"), [(18.1, "matches"), (17.9, "matches"), (19.5, "differs")])
def test_a_measured_area_at_a_confirmed_scale_matches_when_the_schedule_lies_in_its_interval(hall, schedule, check):
    verified = replace(hall, measured=MeasuredArea(18.0, 17.8, 18.2, "vector_verified", 100.0))

    pair = room_match.compare_pair(verified, _row(schedule), "number")

    assert pair.checks["area"] == check
    assert pair.area_difference == pytest.approx(18.0 - schedule, abs=1e-3)


def test_an_outline_holding_two_stamps_gives_its_combined_area_to_neither() -> None:
    drawn = FloorSheet()
    drawn.page.text(*drawn.at(3.5, 5.2), "0.05 Hall", size=9)
    drawn.page.text(*drawn.at(6.5, 5.2), "0.06 Store", size=9)
    sheet = sheet_of(drawn.page)

    rooms = {room.number: room for room in with_measured_areas(sheet, plan_rooms(sheet, 1), 1)}

    assert rooms["0.05"].measured is None and rooms["0.06"].measured is None


def test_a_page_with_no_scale_finds_its_outlines_at_the_assumed_scale_but_measures_no_area() -> None:
    drawn = FloorSheet(stored_region=False, scale_note=False)
    drawn.page.text(*drawn.at(4.5, 5.2), "0.05 Hall", size=9)
    sheet = sheet_of(drawn.page)

    rooms = with_measured_areas(sheet, plan_rooms(sheet, 1), 1)

    assert next(room for room in rooms if room.number == "0.05").measured is None

from __future__ import annotations

import math
import random

import pytest
from agent_testing import ground_truth
from agent_testing.room_plans import ROOMS
from agent_testing.room_plans import RoomPlan
from agent_testing.room_plans import TrueRoom
from agent_testing.sheets import floor
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import A3_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from agent.drawings import page_rooms
from agent.drawings import rooms_found
from agent.drawings import sheet_gaps
from agent.drawings import sheet_rooms
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_scale import Calibration
from agent.drawings.sheet_types import Segment
from agent.drawings.sheet_types import SegmentTable
from agent.drawings.sheet_types import Sheet


def _holding(found: rooms_found.RoomsFound, share: tuple[float, float]) -> list[rooms_found.FoundRoom]:
    return [room for room in found.rooms if Polygon(room.points).contains(ShapelyPoint(share))]


def _centre(plan: RoomPlan, room: TrueRoom, offset: tuple[float, float]) -> tuple[float, float]:
    x0, y0, x1, y1 = room.rect
    return plan.share((x0 + x1) / 2 + offset[0], (y0 + y1) / 2 + offset[1])


def _misses(plan: RoomPlan, found: rooms_found.RoomsFound) -> list[str]:
    misses = []
    for room, offset in plan.truths():
        holding = _holding(found, _centre(plan, room, offset))
        if not room.is_room:
            misses.extend(f"{room.name}@{offset} counted as a room" for _ in holding)
            continue
        if len(holding) != 1:
            misses.append(f"{room.name}@{offset} found {len(holding)} times")
            continue
        answer = holding[0].answer
        if isinstance(answer, Measurement) and not answer.interval[0] <= room.area <= answer.interval[1]:
            misses.append(f"{room.name}@{offset}: true {room.area:.3f}, stated {answer.value:.3f} {answer.interval}")
    return misses


@pytest.fixture(scope="module")
def plan() -> tuple[RoomPlan, Sheet]:
    drawn = RoomPlan()
    return drawn, sheet_of(drawn.page)


class TestAPlanWithDoorsFurnitureHatchingAStairAndATitleBlock:
    def test_every_room_is_found_once_with_its_true_area_inside_the_interval(self, plan):
        drawn, sheet = plan

        found = page_rooms.read_rooms(sheet, Request(calibrations=drawn.calibrations()))

        assert _misses(drawn, found) == []
        assert len(found.rooms) == sum(room.is_room for room in ROOMS) == 7
        assert all(isinstance(room.answer, Measurement) for room in found.rooms)

    def test_the_stair_and_the_crossed_duct_are_fills_and_the_title_block_is_no_room(self, plan):
        drawn, sheet = plan

        found = page_rooms.read_rooms(sheet, Request(calibrations=drawn.calibrations()))

        building = Polygon([drawn.share(*corner) for corner in ((0, 0), (14, 0), (14, 9), (0, 9))])
        assert all(building.contains(Polygon(room.points)) for room in found.rooms)
        assert not _holding(found, drawn.share(12.0, 2.0)) and not _holding(found, drawn.share(10.6, 7.0))

    def test_each_room_names_its_stamp_and_says_whether_the_printed_area_agrees(self, plan):
        drawn, sheet = plan

        found = page_rooms.read_rooms(sheet, Request(calibrations=drawn.calibrations()))

        by_name = {room.stamp.lines[1]: room for room in found.rooms if room.stamp is not None}
        assert set(by_name) == {"Living", "Bedroom", "Bath", "Kitchen", "Storage"}
        assert by_name["Living"].stamp.lines == ("0.01", "Living")
        assert by_name["Living"].answer.printed.agrees is True
        assert by_name["Kitchen"].answer.printed.text == "20,00 m2"
        assert by_name["Kitchen"].answer.printed.agrees is False
        office = _holding(found, _centre(drawn, ROOMS[6], (0.0, 0.0)))[0]
        assert office.stamp is None and office.answer.printed is None

    def test_the_label_sits_inside_its_room(self, plan):
        drawn, sheet = plan

        found = page_rooms.read_rooms(sheet, Request(calibrations=drawn.calibrations()))

        assert all(Polygon(room.points).contains(ShapelyPoint(room.label_at)) for room in found.rooms)

    def test_without_a_usable_scale_the_outlines_and_stamps_come_without_a_number(self, plan):
        _, sheet = plan

        found = page_rooms.read_rooms(sheet, Request())

        assert len(found.rooms) == 7 and found.measured == []
        assert all(isinstance(room.answer, NoNumber) and room.answer.cause == "uncalibrated" for room in found.rooms)
        assert sum(room.stamp is not None for room in found.rooms) == 5
        assert "1:100" in sheet_rooms.geometry_line(found) and "not confirmed" in sheet_rooms.geometry_line(found)


class TestTheFloorSheet:
    @pytest.mark.parametrize("options", [{}, {"hatching": True}, {"scale": 50}, {"rotate": 90}])
    def test_its_four_rooms_are_found_once_at_the_estimated_scale(self, options):
        drawn, sheet = floor(**options)
        truths = [((2.0, 1.5), 12.0), ((7.0, 1.5), 16.2), ((5.0, 3.6), 12.0), ((5.0, 5.1), 18.0)]

        found = page_rooms.read_rooms(sheet, Request())

        assert len(found.rooms) == 4
        for place, area in truths:
            (room,) = _holding(found, drawn.share(*place))
            assert room.answer.provenance == "vector_estimated"
            assert room.answer.interval[0] <= area <= room.answer.interval[1]

    def test_a_page_with_no_scale_at_all_finds_the_outlines_at_an_assumed_scale_and_says_so(self):
        _, sheet = floor(stored_region=False, scale_note=False)

        found = page_rooms.read_rooms(sheet, Request())

        assert len(found.rooms) == 4 and found.measured == []
        assert "an assumed 1:100" in sheet_rooms.geometry_line(found)


def _view_rooms(view) -> list[tuple[str, float, float]]:
    width, depth, left = view.size
    wall, right = view.wall, left + view.partition
    return [
        ("a", (wall + left) / 2, (left - wall) * (depth - 2 * wall)),
        ("b", (right + width - wall) / 2, (width - wall - right) * (depth - 2 * wall)),
    ]


def _truth_miss(found: rooms_found.RoomsFound, label: str, share: tuple[float, float], area: float) -> list[str]:
    holding = _holding(found, share)
    if len(holding) != 1:
        return [f"{label}: found {len(holding)} times"]
    answer = holding[0].answer
    if not isinstance(answer, Measurement):
        return [f"{label}: {answer.reason}"]
    low, high = answer.interval
    return [] if low <= area <= high else [f"{label}: true {area:.3f}, stated {low:.3f}..{high:.3f}"]


def test_every_room_of_the_ground_truth_set_is_found_once_inside_its_interval():
    wrong = []
    for item in ground_truth.read_set():
        found = page_rooms.read_rooms(item.sheet, Request(calibrations=item.calibrations()))
        wrong += [
            miss
            for number, view in enumerate(item.truth.views, start=1)
            for name, x, area in _view_rooms(view)
            for miss in _truth_miss(found, f"{item.truth.name}/{number}/{name}", view.share(x, view.size[1] / 2), area)
        ]

    assert wrong == []


def test_a_dense_a1_sheet_of_sixteen_flats_is_read_whole():
    drawn = RoomPlan(columns=4, rows=4, noise=40_000)
    sheet = sheet_of(drawn.page)
    assert len(sheet.segments) > 40_000

    found = page_rooms.read_rooms(sheet, Request(calibrations=drawn.calibrations()))

    assert _misses(drawn, found) == []
    assert len(found.rooms) == 16 * 7


def test_two_stamps_in_one_outline_are_named_as_a_possibly_missing_wall():
    page = SheetPage()
    page.style(width=0.5)
    per_metre = 72 / 0.0254 / 100
    page.rect(200, 300, 6 * per_metre, 3 * per_metre)
    for x, name in ((1.0, "Bed"), (4.0, "Study")):
        page.text(200 + x * per_metre, 300 + 1.6 * per_metre, name, size=9)
        page.text(200 + x * per_metre, 300 + 1.2 * per_metre, "9,00 m2", size=9)
    calibration = [Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / per_metre, 300.0, "a person's calibration")]

    found = page_rooms.read_rooms(sheet_of(page), Request(calibrations=calibration))

    (room,) = found.rooms
    assert room.stamps_inside == 2
    assert any("2 room stamps lie inside this outline" in note for note in room.answer.notes)


def _two_rooms() -> tuple[Sheet, float]:
    page = SheetPage()
    page.style(width=0.5)
    per_metre = 72 / 0.0254 / 100
    page.rect(100, 300, 4 * per_metre, 3 * per_metre)
    page.rect(700, 300, 4 * per_metre, 3 * per_metre)
    return sheet_of(page), 1 / per_metre


@pytest.mark.parametrize("other", [(0.0, 0.0, *A3_LANDSCAPE), (600.0, 0.0, *A3_LANDSCAPE)], ids=["page", "detail"])
def test_a_second_scale_on_the_page_loses_no_room(other):
    sheet, scale = _two_rooms()
    whole = Calibration((0.0, 0.0, *A3_LANDSCAPE), scale, 300.0, "a person's calibration", base=True)
    second = Calibration(other, scale * 1.2, 300.0, "a person's calibration")

    found = sheet_rooms.detect_rooms(sheet, Request(calibrations=(whole, second)))

    assert len(found.rooms) == 2


def test_a_scan_has_no_rooms_to_find():
    sheet = Sheet(100, 100, 35, 35, None, 0, 1.0, SegmentTable.of([]), (), (), True)

    answer = page_rooms.read_rooms(sheet, Request())

    assert isinstance(answer, NoNumber) and answer.cause == "scan"


def _facing_by_hand(places, directions, gap_pt: float) -> set[tuple[int, int]]:
    along = math.cos(math.radians(sheet_gaps.IN_LINE_DEGREES))
    nearest = {}
    for first, (place, unit) in enumerate(zip(places, directions, strict=True)):
        for second, (there, facing) in enumerate(zip(places, directions, strict=True)):
            gap = math.dist(place, there)
            if not 0.25 < gap <= gap_pt or unit[0] * facing[0] + unit[1] * facing[1] > -along:
                continue
            ahead = ((there[0] - place[0]) * unit[0] + (there[1] - place[1]) * unit[1]) / gap
            aside = abs((there[0] - place[0]) * unit[1] - (there[1] - place[1]) * unit[0])
            if ahead >= along and aside <= sheet_gaps.IN_LINE_OFFSET_PT:
                nearest[first] = min(nearest.get(first, (math.inf, second)), (gap, second))
    return {(min(first, second), max(first, second)) for first, (_, second) in nearest.items()}


def test_door_openings_are_closed_exactly_as_a_search_of_every_pair_closes_them():
    rng = random.Random(20261202)
    segments = []
    for _ in range(400):
        x, y, angle = rng.uniform(0, 500), rng.uniform(0, 400), rng.choice([0, 90, 179.6, 0.3, rng.uniform(0, 360)])
        ux, uy = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        segments.append(Segment(x, y, x + 20 * ux, y + 20 * uy, 0.5, False, False, 0))
        gap, aside = rng.uniform(0.1, 40), rng.uniform(-0.7, 0.7)
        start = (x + (20 + gap) * ux - aside * uy, y + (20 + gap) * uy + aside * ux)
        segments.append(Segment(*start, start[0] + 20 * ux, start[1] + 20 * uy, 0.5, False, False, 0))
    sheet = Sheet(500, 400, 0, 0, None, 0, 1.0, SegmentTable.of(segments), (), (), False)
    places, directions = sheet_gaps.outward_ends(sheet, range(len(segments)))

    bridges = sheet_gaps.openings(sheet, range(len(segments)), 34.0)

    expected = _facing_by_hand(places.tolist(), directions.tolist(), 34.0)
    got = {tuple(sorted(tuple(round(v, 6) for v in point) for point in line.coords)) for line in bridges}
    assert len(expected) > 100
    assert got == {tuple(sorted(tuple(round(v, 6) for v in places[i]) for i in pair)) for pair in expected}


def test_a_room_outside_a_local_calibration_is_found_at_the_assumed_scale_not_the_calibrated_one():
    page = SheetPage()
    page.style(width=0.5)
    per_metre = 72 / 0.0254 / 100
    page.rect(200, 300, 3 * per_metre, 2 * per_metre)
    detail = Calibration((900.0, 50.0, 1150.0, 250.0), 1 / (5 * per_metre), 100.0, "a person's calibration")

    found = page_rooms.read_rooms(sheet_of(page), Request(calibrations=[detail]))

    (room,) = found.rooms
    assert Polygon(room.points).area > 0
    assert "an assumed 1:100" in sheet_rooms.geometry_line(found)


def _room_with_a_wide_window_and_a_door(page: SheetPage, per_metre: float) -> None:
    def at(x: float, y: float) -> tuple[float, float]:
        return 200 + x * per_metre, 300 + y * per_metre

    def wall(x0: float, y0: float, x1: float, y1: float) -> None:
        page.line(*at(x0, y0), *at(x1, y1))

    page.style(width=0.8)
    for y, gap in ((0.0, (1.0, 1.9)), (4.0, (1.5, 3.5))):
        face = -0.25 if y == 0.0 else 4.25
        for level in (y, face):
            wall(-0.25 if level == face else 0.0, level, gap[0], level)
            wall(gap[1], level, 5.25 if level == face else 5.0, level)
        for x in gap:
            wall(x, y, x, face)
    for x, face in ((0.0, -0.25), (5.0, 5.25)):
        wall(x, 0.0, x, 4.0)
        wall(face, -0.25, face, 4.25)
    page.style(width=0.2)
    for level in (4.0, 4.125, 4.25):
        wall(1.5, level, 3.5, level)
    wall(1.9, 0.0, 1.9, 0.9)
    page.curve(at(1.9, 0.9), at(1.4, 0.9), at(1.0, 0.5), at(1.0, 0.0))
    page.text(*at(2.5, 2.2), "Living", size=9)
    page.text(*at(2.5, 1.8), "20,00 m2", size=9)


def test_a_room_closes_across_a_window_wider_than_a_door_and_keeps_the_floor_under_its_door_swing():
    page = SheetPage()
    per_metre = 72 / 0.0254 / 100
    _room_with_a_wide_window_and_a_door(page, per_metre)
    calibration = [Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / per_metre, 300.0, "a person's calibration")]

    found = page_rooms.read_rooms(sheet_of(page), Request(calibrations=calibration))

    (room,) = [room for room in found.rooms if room.stamp is not None]
    assert isinstance(room.answer, Measurement)
    assert room.answer.interval[0] <= 20.0 <= room.answer.interval[1]
    assert room.answer.value == pytest.approx(20.0, abs=0.05)

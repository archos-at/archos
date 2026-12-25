from __future__ import annotations

import random

import pytest
from agent_testing import ground_truth
from agent_testing.sheets import floor
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import A3_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage
from shapely.geometry import Polygon
from shapely.geometry import box

from agent.drawings import sheet_room
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_scale import Calibration

PER_METRE = 72 / 0.0254 / 100


@pytest.fixture(scope="module")
def drawn() -> list[ground_truth.Drawn]:
    return ground_truth.read_set()


def _rooms(item: ground_truth.Drawn, seed: int) -> list[tuple[str, tuple[float, float], float]]:
    rng = random.Random(seed)
    probes = []
    for number, view in enumerate(item.truth.views, start=1):
        width, depth, left = view.size
        wall, right = view.wall, left + view.partition
        inner = depth - 2 * wall
        for name, (x0, x1), area in (
            ("a", (wall, left), (left - wall) * inner),
            ("b", (right, width - wall), (width - wall - right) * inner),
        ):
            for copy in range(4):
                at = (rng.uniform(x0 + 0.2, x1 - 0.2), rng.uniform(wall + 0.2, depth - wall - 0.2))
                probes.append((f"{item.truth.name}/view{number}/room_{name}#{copy}", view.share(*at), area))
    return probes


def _outside(drawn, calibrated: bool) -> tuple[int, int, list[str]]:
    stated, asked, wrong = 0, 0, []
    for item in drawn:
        request = Request(calibrations=item.calibrations() if calibrated else ())
        for name, place, area in _rooms(item, 20261202):
            answer = sheet_room.room(item.sheet, place, request)
            asked += 1
            if not isinstance(answer, Measurement):
                continue
            stated += 1
            if not answer.interval[0] <= area <= answer.interval[1]:
                wrong.append(f"{name}: true {area:.3f}, stated {answer.value:.3f} {answer.interval}")
    return stated, asked, wrong


class TestTheGroundTruthSet:
    def test_with_a_correct_calibration_every_room_is_found_and_its_true_area_lies_in_the_interval(self, drawn):
        stated, asked, wrong = _outside(drawn, calibrated=True)

        assert not wrong, "\n".join(wrong[:20])
        assert stated == asked > 150

    def test_without_a_calibration_no_area_is_stated_outside_its_interval(self, drawn):
        stated, asked, wrong = _outside(drawn, calibrated=False)

        assert not wrong, "\n".join(wrong[:20])
        assert stated > 60

    def test_the_door_opening_is_closed_so_the_two_rooms_stay_apart_and_the_table_does_not_cut_the_room(self, drawn):
        item = next(item for item in drawn if item.truth.name == "stored_region")
        view = item.truth.views[0]
        width, depth, left = view.size
        wall = view.wall

        room_a = sheet_room.room(item.sheet, view.share(wall + 0.5, depth / 2), Request())
        room_b = sheet_room.room(item.sheet, view.share(width - wall - 0.5, depth / 2), Request())

        assert room_a.value == pytest.approx((left - wall) * (depth - 2 * wall), rel=1e-4)
        assert room_b.value == pytest.approx((width - wall - left - view.partition) * (depth - 2 * wall), rel=1e-4)
        assert len(room_a.points) == len(room_b.points) == 4
        assert room_a.perimeter == pytest.approx(2 * (left - wall + depth - 2 * wall), rel=1e-4)


class TestTheStamp:
    def test_the_stamp_inside_is_named_and_its_printed_area_agrees(self):
        drawn, sheet = floor()

        answer = sheet_room.room(sheet, drawn.share(2.0, 1.0), Request())

        assert isinstance(answer, Measurement) and answer.quantity == "area" and answer.unit == "m2"
        assert answer.value == pytest.approx(12.0, abs=1e-3)
        assert answer.room == ("Wohnen",)
        assert answer.printed.text == "12,00 m2" and answer.printed.metres == 12.0 and answer.printed.agrees is True
        assert "Room stamp inside the outline, as printed: Wohnen." in render(answer)
        assert "Printed area in the room stamp: 12,00 m2 (agrees)." in render(answer)

    def test_a_room_without_a_stamp_is_still_measured(self):
        drawn, sheet = floor()

        answer = sheet_room.room(sheet, drawn.share(5.0, 5.0), Request())

        assert answer.value == pytest.approx(18.0, abs=1e-3) and answer.room == () and answer.printed is None

    def test_a_printed_area_the_outline_does_not_hold_disagrees(self):
        page, calibration = _plain_room(stamp="14,00 m2")

        answer = sheet_room.room(sheet_of(page), _share(page, 2.0, 1.5), Request(calibrations=calibration))

        assert answer.value == pytest.approx(12.0, abs=1e-3)
        assert answer.printed.agrees is False and "(DISAGREES)" in render(answer)


def _at(x_m: float, y_m: float) -> tuple[float, float]:
    return 200 + x_m * PER_METRE, 300 + y_m * PER_METRE


def _share(page: SheetPage, x_m: float, y_m: float) -> tuple[float, float]:
    return page.shown_share(*_at(x_m, y_m))


def _plain_room(stamp: str = "", opening: tuple[float, float] | None = None, frame: bool = False):
    page = SheetPage()
    page.style(width=0.5)
    corners = [(0.0, 0.0), (4.0, 0.0), (4.0, 3.0), (0.0, 3.0)]
    if opening is None:
        page.polyline([_at(*corner) for corner in corners], close=True)
    else:
        low, high = opening
        page.polyline([_at(low, 0.0), _at(0.0, 0.0), _at(0.0, 3.0), _at(4.0, 3.0), _at(4.0, 0.0), _at(high, 0.0)])
    if frame:
        page.rect(20, 20, A3_LANDSCAPE[0] - 40, A3_LANDSCAPE[1] - 40)
    if stamp:
        page.text(*_at(1.5, 1.6), "Bad", size=9)
        page.text(*_at(1.5, 1.2), stamp, size=9)
    calibration = [Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / PER_METRE, 300.0, "a person's calibration")]
    return page, calibration


class TestRefusals:
    def test_an_opening_wider_than_a_door_is_not_closed_and_the_room_is_refused_rather_than_leaking(self):
        page, calibration = _plain_room(opening=(1.0, 3.0))

        answer = sheet_room.room(sheet_of(page), _share(page, 2.0, 1.5), Request(calibrations=calibration))

        assert isinstance(answer, NoNumber) and answer.cause == "no_room"
        assert "no closed room was found" in answer.reason

    def test_a_door_wide_opening_is_closed_along_the_walls_line(self):
        page, calibration = _plain_room(opening=(1.5, 2.5))

        answer = sheet_room.room(sheet_of(page), _share(page, 2.0, 1.5), Request(calibrations=calibration))

        assert answer.value == pytest.approx(12.0, abs=1e-3)

    def test_the_space_between_the_sheets_frame_and_the_building_is_no_room(self):
        page, calibration = _plain_room(frame=True)

        answer = sheet_room.room(sheet_of(page), (0.9, 0.9), Request(calibrations=calibration))

        assert isinstance(answer, NoNumber) and answer.cause == "no_room"

    def test_without_a_usable_scale_there_is_no_number(self):
        page, _ = _plain_room()

        answer = sheet_room.room(sheet_of(page), _share(page, 2.0, 1.5), Request())

        assert isinstance(answer, NoNumber) and answer.cause == "uncalibrated"

    def test_a_point_off_the_page_is_refused(self):
        _, sheet = floor()

        assert isinstance(sheet_room.room(sheet, (1.2, 0.5), Request()), NoNumber)


def test_a_line_weight_outline_leaves_its_piers_out_and_judges_the_area_with_them():
    page = SheetPage()
    page.style(width=0.5)
    page.rect(100, 100, 4 * PER_METRE, 3 * PER_METRE)
    pier = box(200, 150, 200 + 0.5 * PER_METRE, 150 + 0.5 * PER_METRE)
    room = Polygon(box(100, 100, 100 + 4 * PER_METRE, 100 + 3 * PER_METRE).exterior.coords, [pier.exterior.coords])
    calibration = [Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / PER_METRE, 300.0, "a person's calibration")]

    outline, points = sheet_room.Outline(room, 0.5, 1), sheet_room.outline_points(room)

    answer = sheet_room.measured_outline(sheet_of(page), outline, points, Request(calibrations=calibration), None)

    assert answer.value == pytest.approx(11.75, abs=1e-3)
    (piers,) = answer.judgements
    assert (piers.kind, piers.count) == ("piers", 1) and piers.otherwise == pytest.approx(12.0, abs=1e-3)
    assert not any("counted in" in note for note in answer.notes)


@pytest.mark.parametrize(
    ("printed", "value"),
    [
        ("12,00 m2", 12.0),
        ("Halle 1.234,56 m²", 1234.56),
        ("1'234.56 m²", 1234.56),
        ("F: 1 234,56 m²", 1234.56),
        ("1\u202f234,56 m²", 1234.56),
        ("ca.25,50 m²", 25.5),
        ("23.456 m²", 23.456),
        ("Büro 1 105,23 m²", None),
        ("1 105,23 m²", None),
        ("1.250 m²", None),
    ],
)
def test_a_printed_area_is_read_with_its_thousands_or_not_at_all(printed, value):
    assert sheet_room._printed_value(printed)[0] == value

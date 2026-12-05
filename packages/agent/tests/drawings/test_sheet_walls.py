from __future__ import annotations

import math

import pytest
from agent_testing import curved_plans
from agent_testing import ground_truth
from agent_testing import room_plans
from agent_testing.room_plans import RoomPlan
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import A3_LANDSCAPE
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_room
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_scale import Calibration
from agent.drawings.sheet_scale import scale_at
from agent.drawings.sheet_walls import read_walls
from agent.drawings.wall_lines import wall_at

PER_METRE = 72 / 0.0254 / 100
ORIGIN = (150.0, 150.0)
LAB = Request(calibrations=(Calibration((0.0, 0.0, *A3_LANDSCAPE), 1 / PER_METRE, 300.0, "lab"),))


def _pt(x: float, y: float) -> tuple[float, float]:
    return ORIGIN[0] + x * PER_METRE, ORIGIN[1] + y * PER_METRE


def _close(answer: object, true: float) -> bool:
    return isinstance(answer, Measurement) and abs(answer.value - true) <= max(0.02 * true, 0.15)


class ThinPartitions(RoomPlan):
    """The lab floor with its partitions drawn as thin as the furniture."""

    def _walls(self, offset: tuple[float, float]) -> None:
        self.page.style(width=room_plans.WALL_PT)
        for rect in room_plans.EXTERIOR:
            self._rect(rect, offset)
        self.page.style(width=room_plans.DETAIL_PT)
        for (x0, y0, x1, y1), gaps in room_plans.PARTITIONS:
            stations = [x0, *(edge for gap in gaps for edge in gap), x1]
            for start, end in zip(stations[::2], stations[1::2], strict=True):
                self._rect((start, y0, end, y1), offset)


@pytest.mark.parametrize("plan", [RoomPlan, ThinPartitions], ids=["walls heavier than furniture", "walls as thin"])
def test_every_room_of_a_furnished_floor_is_its_own_whatever_the_line_weights(plan):
    drawn = plan()
    sheet = sheet_of(drawn.page)
    request = Request(calibrations=tuple(drawn.calibrations()))
    wrong = []
    for room, (dx, dy) in drawn.truths():
        x0, y0, x1, y1 = room.rect
        answer = sheet_room.room(sheet, drawn.share((x0 + x1) / 2 + dx, (y0 + y1) / 2 + dy + 0.05), request)
        if not _close(answer, room.area):
            wrong.append(f"{room.name}: true {room.area:.2f}, {getattr(answer, 'value', answer)}")
    assert not wrong


@pytest.mark.parametrize("gap", [0.9, 1.6, 2.4])
def test_an_opening_wider_than_a_door_still_parts_two_rooms_along_the_wall_line(gap):
    page = SheetPage()
    page.style(width=0.5)
    page.polyline([_pt(-0.3, -0.3), _pt(8.42, -0.3), _pt(8.42, 4.3), _pt(-0.3, 4.3)], close=True)
    page.polyline([_pt(0, 0), _pt(8.12, 0), _pt(8.12, 4), _pt(0, 4)], close=True)
    for x in (4.0, 4.12):
        page.line(*_pt(x, 0), *_pt(x, 2 - gap / 2))
        page.line(*_pt(x, 2 + gap / 2), *_pt(x, 4))

    answer = sheet_room.room(sheet_of(page), page.shown_share(*_pt(2, 2)), LAB)

    assert _close(answer, 16.0)
    assert "each wall read as two parallel lines" in " ".join(answer.notes)
    wide = [j for j in answer.judgements if j.kind == "wide_openings"]
    if gap > 1.2:
        assert len(wide) == 1 and abs(wide[0].widest_m - gap) <= 0.05 and wide[0].otherwise is None
    else:
        assert not wide


@pytest.mark.parametrize("make", curved_plans.PLANS, ids=lambda make: make.__name__)
def test_a_room_with_curved_walls_is_measured_along_its_curves(make):
    plan = make()
    sheet = sheet_of(plan.page)
    request = Request(calibrations=(curved_plans.CALIBRATION,))
    for name, at, true in plan.probes:
        answer = sheet_room.room(sheet, plan.page.shown_share(*curved_plans.pt(*at)), request)
        assert _close(answer, true), f"{plan.name}, {name}: true {true:.2f}, {getattr(answer, 'value', answer)}"


@pytest.mark.parametrize("upright", [False, True], ids=["across", "upright"])
@pytest.mark.parametrize(
    "tilts", [(0.002, 0.002), (0.002, -0.002), (-0.002, 0.002)], ids=["same way", "apart", "apart back"]
)
def test_a_doorway_closes_however_drawing_noise_tilts_the_two_pieces_of_a_wall_beside_it(upright, tilts):
    def at(x: float, y: float) -> tuple[float, float]:
        return _pt(y, x) if upright else _pt(x, y)

    page = SheetPage()
    page.style(width=0.5)
    page.polyline([at(-0.3, -0.3), at(8.3, -0.3), at(8.3, 8.3), at(-0.3, 8.3)], close=True)
    page.polyline([at(0, 0), at(8, 0), at(8, 8), at(0, 8)], close=True)
    for y in (4.0, 4.175):
        for (x0, x1), tilt in zip(((0, 3.55), (4.45, 8)), tilts, strict=True):
            (ax, ay), (bx, by) = at(x0, y), at(x1, y)
            page.line(ax, ay, bx + tilt * upright, by + tilt * (not upright))

    answer = sheet_room.room(sheet_of(page), page.shown_share(*at(2, 2)), LAB)

    assert _close(answer, 32.0), getattr(answer, "value", answer)


@pytest.mark.parametrize("doors", [(90,), (45,), (90, 270), (0, 180), (30, 150)], ids=str)
def test_a_round_room_is_closed_at_every_door_wherever_on_the_circle_it_is(doors):
    inner, outer, door = 3.7, 4.0, 1.0
    page = SheetPage()
    page.style(width=0.5)
    page.polyline([curved_plans.pt(x, y) for x, y in ((2.5, 2.5), (13.5, 2.5), (13.5, 13.5), (2.5, 13.5))], close=True)
    page.polyline([curved_plans.pt(x, y) for x, y in ((2.2, 2.2), (13.8, 2.2), (13.8, 13.8), (2.2, 13.8))], close=True)
    half = math.degrees(door / 2 / ((inner + outer) / 2))
    for k, centre in enumerate(doors):
        following = doors[(k + 1) % len(doors)] + (360 if k + 1 == len(doors) else 0)
        for radius in (inner, outer):
            curved_plans.arc(page, (8, 8), radius, (centre + half, following - half))

    answer = sheet_room.room(
        sheet_of(page), page.shown_share(*curved_plans.pt(8.5, 8.5)), Request(calibrations=(curved_plans.CALIBRATION,))
    )

    assert _close(answer, math.pi * inner**2), getattr(answer, "value", answer)


def test_a_wc_cabin_whose_only_door_opens_into_the_room_is_part_of_it():
    page = SheetPage()
    page.style(width=0.5)
    page.polyline([_pt(-0.3, -0.3), _pt(5.3, -0.3), _pt(5.3, 4.3), _pt(-0.3, 4.3)], close=True)
    page.polyline([_pt(0, 0), _pt(5, 0), _pt(5, 4), _pt(0, 4)], close=True)
    # a cabin 1.2 x 1.5 in the corner, partitions 0.1, a 0.7 m door with its leaf drawn open into the room
    page.polyline([_pt(1.2, 0), _pt(1.2, 1.5), _pt(0.85, 1.5)])
    page.polyline([_pt(1.3, 0), _pt(1.3, 1.6), _pt(0.85, 1.6)])
    page.line(*_pt(0.85, 1.5), *_pt(0.85, 1.6))
    page.polyline([_pt(0, 1.5), _pt(0.15, 1.5), _pt(0.15, 1.6), _pt(0, 1.6)])
    page.style(width=0.18)
    page.line(*_pt(0.15, 1.6), *_pt(0.15, 2.3))
    page.text(*_pt(3, 2.5), "Bath")

    answer = sheet_room.room(sheet_of(page), page.shown_share(*_pt(3, 2)), LAB)

    partitions = 1.3 * 1.6 - 1.2 * 1.5
    assert _close(answer, 5 * 4 - partitions)
    (judgement,) = answer.judgements
    assert judgement.kind == "annexes" and judgement.count == 1
    assert abs(judgement.otherwise - (5 * 4 - 1.3 * 1.6)) <= 0.05
    assert "Judgement, not read from the drawing" in render(answer)


def test_a_click_on_a_wall_names_its_centre_line_length_thickness_and_openings():
    wrong, asked = [], 0
    for item in ground_truth.read_set():
        request = Request(calibrations=item.calibrations())
        for number, view in enumerate(item.truth.views, start=1):
            width, depth, left = view.size
            metres = scale_at(item.sheet, item.sheet.point(view.share(width / 2, depth / 2)), request.calibrations)
            for name, (x, y), thickness, length, openings in (
                ("top wall", (width * 0.75, view.wall / 2), view.wall, width - view.wall, []),
                ("left wall", (view.wall / 2, depth / 2), view.wall, depth - view.wall, []),
                (
                    "partition",
                    (left + view.partition / 2, depth - view.wall - 0.4),
                    view.partition,
                    depth - view.wall,
                    [0.9],
                ),
            ):
                if item.truth.name == "print_rounded_long" and name == "partition":
                    continue  # a 1 m partition whose stub below the door is shorter than it is thick: a pier
                point = item.sheet.point(view.share(x, y))
                plan = read_walls(item.sheet, metres.metres_per_point, point)
                found = wall_at(plan.walls, plan.metres, point)
                asked += 1
                if (
                    found is None
                    or abs(found.thickness_m - thickness) > 0.02
                    or abs(found.length_m - length) > 0.05
                    or [round(o, 1) for o in found.openings_m] != openings
                ):
                    wrong.append(f"{item.truth.name}/{number} {name}: {found}")
    assert asked > 50 and not wrong


def test_a_click_inside_a_room_is_on_no_wall():
    drawn = RoomPlan()
    sheet = sheet_of(drawn.page)
    point = sheet.point(drawn.share(2.4, 2.0))
    plan = read_walls(sheet, drawn.metres_per_point, point)

    assert wall_at(plan.walls, plan.metres, point) is None

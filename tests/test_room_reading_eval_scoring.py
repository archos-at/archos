from __future__ import annotations

import pytest

from scripts.room_reading_eval import labels
from scripts.room_reading_eval.labels import Outline
from scripts.room_reading_eval.labels import Page
from scripts.room_reading_eval.labels import TrueRoom
from scripts.room_reading_eval.report import compare
from scripts.room_reading_eval.report import render
from scripts.room_reading_eval.scoring import Found
from scripts.room_reading_eval.scoring import found_scale
from scripts.room_reading_eval.scoring import score
from scripts.room_reading_eval.scoring import totals

SQUARE = ((0.1, 0.1), (0.3, 0.1), (0.3, 0.3), (0.1, 0.3))
NEXT_DOOR = ((0.3, 0.1), (0.5, 0.1), (0.5, 0.3), (0.3, 0.3))
BOTH = ((0.1, 0.1), (0.5, 0.1), (0.5, 0.3), (0.1, 0.3))
KITCHEN = TrueRoom("0.02", "Küche", (Outline(SQUARE, 20.0),))
HALL = TrueRoom(None, "", (Outline(NEXT_DOOR, 20.0),), required=False)
PLAN = Page("00000000-0000-0000-0000-000000000001", 1, "", "rooms", 100.0, (KITCHEN, HALL))


def _found(points=SQUARE, label="0.02", name="Küche / Kitchen", value=20.1, spread=0.15, scale=100.0) -> Found:
    return Found(points, label, name, value, value - spread, value + spread, scale)


def test_every_labelled_page_loads_with_its_rooms_and_scale():
    pages = labels.load()

    assert {page.kind for page in pages} == {"rooms", "too_dense", "scan"}
    assert all(page.required and page.scale for page in pages if page.kind == "rooms")
    assert sum(len(page.required) for page in pages) >= 60


def test_a_room_read_exactly_is_right():
    (verdict, _) = score(PLAN, [_found()], None, {}).verdicts

    assert verdict.right and verdict.iou == pytest.approx(1.0)


def test_an_outline_off_by_more_than_the_bar_is_wrong_even_when_its_area_holds():
    shifted = tuple((x + 0.006, y) for x, y in SQUARE)

    (verdict, _) = score(PLAN, [_found(shifted)], None, {}).verdicts

    assert not verdict.outline_right and verdict.area_right and not verdict.right


def test_a_stated_area_more_than_one_percent_off_is_wrong():
    (verdict, _) = score(PLAN, [_found(value=20.3)], None, {}).verdicts

    assert verdict.outline_right and not verdict.area_close and not verdict.area_right
    assert verdict.area_error == pytest.approx(0.015)
    assert "true 20.00 m2, stated 20.30 (20.15 to 20.45)" in verdict.why()


def test_an_interval_wider_than_two_percent_is_wrong_even_around_the_exact_area():
    (verdict, _) = score(PLAN, [_found(value=20.0, spread=10.0)], None, {}).verdicts

    assert verdict.area_close and not verdict.area_right and not verdict.right


def test_the_median_error_counts_every_room_with_an_area_and_none_without():
    page = Page(PLAN.doc, 1, "", "rooms", 100.0, (KITCHEN, TrueRoom("0.03", "Bad", (Outline(NEXT_DOOR, 10.0),))))
    found = [_found(value=20.2), Found(NEXT_DOOR, "0.03", "Bad")]

    total = totals([score(page, found, None, {})])

    assert total.median_error == pytest.approx(0.01) and total.area_close == 1


def test_the_scale_found_without_a_calibration_is_right_within_one_percent():
    assert found_scale([_found(), _found(scale=100.0), _found(scale=50.0), Found(SQUARE, scale=200.0)]) == 100.0
    assert found_scale([Found(SQUARE)]) is None
    assert score(PLAN, [_found()], None, {}, scale=100.4).scale_right
    assert not score(PLAN, [_found()], None, {}, scale=101.3).scale_right
    assert not score(PLAN, [_found()], None, {}, scale=None).scale_right


def test_a_number_printed_with_its_name_on_one_line_is_the_number():
    (verdict, _) = score(PLAN, [_found(label="0.02 Küche", name="0.02 Küche")], None, {}).verdicts

    assert verdict.label_right and verdict.name_right


def test_a_wrong_number_or_a_missing_name_is_wrong():
    wrong_number = score(PLAN, [_found(label="0.03")], None, {}).verdicts[0]
    no_name = score(PLAN, [_found(name="")], None, {}).verdicts[0]

    assert not wrong_number.right and not no_name.right


def test_two_rooms_read_as_one_match_the_one_they_overlap_most_and_miss_the_other():
    wider = ((0.1, 0.1), (0.4, 0.1), (0.4, 0.3), (0.1, 0.3))
    page = score(PLAN, [_found(wider)], None, {})

    assert [verdict.found is not None for verdict in page.verdicts] == [True, False]
    assert not page.verdicts[0].outline_right


def test_an_outline_nobody_listed_is_a_non_room_in_the_sum_only_when_it_carries_an_area():
    elsewhere = ((0.6, 0.6), (0.7, 0.6), (0.7, 0.7), (0.6, 0.7))
    page = score(PLAN, [_found(), _found(elsewhere, None, ""), Found(elsewhere, None, "")], None, {})

    assert page.non_rooms_in_sum == 1 and len(page.extra) == 2


def test_an_optional_room_found_is_no_non_room_and_missing_it_costs_nothing():
    with_hall = score(PLAN, [_found(), _found(NEXT_DOOR, None, "")], None, {})
    without = score(PLAN, [_found()], None, {})

    assert with_hall.non_rooms_in_sum == 0
    assert totals([with_hall]).right == totals([without]).right == totals([without]).rooms == 1


def test_an_accepted_other_reading_counts_as_right_with_its_own_area():
    room = TrueRoom("4", "Küche", (Outline(SQUARE, 20.0), Outline(BOTH, 40.0)))
    page = Page(PLAN.doc, 1, "", "rooms", 100.0, (room,))

    (verdict,) = score(page, [_found(BOTH, "4", "Küche", value=40.0)], None, {}).verdicts

    assert verdict.variant == 1 and verdict.right


def test_a_dense_page_is_right_only_when_it_is_refused_as_too_dense():
    dense = Page(PLAN.doc, 2, "", "too_dense", 200.0)

    assert score(dense, None, "too_dense", {}).refused_rightly
    assert not score(dense, [], None, {}).refused_rightly


def test_the_report_and_the_comparison_name_the_bar_and_each_wrong_room():
    before = [score(PLAN, [_found(value=21.0)], None, {"outlines": 3.0})]
    after = [score(PLAN, [_found()], None, {"outlines": 1.0})]

    report = render("today", before)

    assert "Rooms right without a correction: 0/1 (0 %) (bar ≥ 95 %)" in report
    assert "0.02 Küche: true 20.00 m2" in report
    assert "- Median area error: 5.00 %" in report and "- Scale found without a calibration: 0/1 (0 %)" in report
    assert "| Rooms right without a correction | 0/1 (0 %) | 1/1 (100 %) |" in compare(("today", before), ("w", after))


def test_the_report_names_each_room_of_the_numbered_plan_not_found_whole():
    rooms = [
        {"name": "Gang / Hallway", "drawn_m2": 55.68, "found_m2": [27.84]},
        {"name": "Büro / Office", "drawn_m2": 14.49, "found_m2": [14.5]},
        {"name": "Bad / Bathroom", "drawn_m2": 10.08, "found_m2": [None]},
    ]

    report = render("today", [score(PLAN, [_found()], None, {})], numbered_plan=rooms)

    assert "- Numbered plan, rooms found whole within 1 %: 1/3 (33 %)" in report
    assert "  - Gang / Hallway: drawn 55.68 m², found 27.84" in report
    assert "  - Bad / Bathroom: drawn 10.08 m², found no area" in report
    assert "Büro / Office" not in report

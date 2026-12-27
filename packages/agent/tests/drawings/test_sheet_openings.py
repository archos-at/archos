from __future__ import annotations

import pytest
from agent_testing import drawing_sheets
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_openings
from agent.drawings.sheet_diff import Alignment
from agent.drawings.sheet_diff import align
from agent.drawings.sheet_openings import reconcile
from agent.drawings.sheet_openings import tagged_openings
from agent.drawings.sheet_openings import walled_through
from agent.knowledge.revision_geometry import compare_pages
from agent.knowledge.revision_geometry import read_page


@pytest.fixture(scope="module")
def sheets(tmp_path_factory) -> dict[str, bytes]:
    folder = tmp_path_factory.mktemp("drawing_sheets")
    return {
        "B": drawing_sheets.floor_plan(folder, "B"),
        "C": drawing_sheets.floor_plan(folder, "C"),
        "TWP": drawing_sheets.engineer_plan(folder),
    }


def _walled(older: bytes, newer: bytes) -> list[str]:
    first, second = read_page(older, 1), read_page(newer, 1)
    alignment = align(first, second)
    assert isinstance(alignment, Alignment), alignment
    return [match.tag for match in reconcile(first, second, alignment) if match.counterpart == "wall"]


def test_a_hatched_plan_compares_only_diagonals_that_start_at_the_same_place(monkeypatch):
    page = SheetPage()
    page.style(width=0.25)
    for number in range(400):
        x = 40 + number * 2
        page.line(x, 100, x + 30, 130)
        page.line(x, 300, x + 30, 270)
    page.line(100, 500, 130, 530)
    page.line(100, 530, 130, 500)
    compared = []
    same = sheet_openings._same
    monkeypatch.setattr(sheet_openings, "_same", lambda a, b: compared.append(1) or same(a, b))

    boxes = sheet_openings.crossed_boxes(sheet_of(page))

    assert len(boxes) == 1 and len(compared) < 800


class TestTheEngineersOpeningPlan:
    def test_each_crossed_box_keeps_its_printed_tag_and_size(self, sheets):
        found = tagged_openings(read_page(sheets["TWP"], 1))

        assert [(opening.tag, opening.size) for opening in found] == [
            ("WD 01", "80/210"),
            ("WD 02", "80/210"),
            ("WD 03", "90/210"),
            ("WD 04", "90/210"),
            ("WD 05", "100/210"),
            ("WD 06", "90/210"),
            ("WD 07", "90/210"),
        ]

    def test_on_our_index_c_only_wd_05_meets_a_wall(self, sheets):
        assert _walled(sheets["TWP"], sheets["C"]) == ["WD 05"]

    def test_either_way_round_and_on_index_b_whose_bath_door_sat_elsewhere(self, sheets):
        assert _walled(sheets["C"], sheets["TWP"]) == ["WD 05"]
        assert _walled(sheets["B"], sheets["TWP"]) == ["WD 01", "WD 05"]

    def test_two_indices_of_our_own_plan_tag_no_opening(self, sheets):
        assert _walled(sheets["B"], sheets["C"]) == []

    def test_the_compare_names_wd_05_and_its_difference(self, sheets):
        found = compare_pages(sheets["TWP"], sheets["C"], 1)

        assert found is not None
        assert found.summary[1] == (
            'Opening "WD 05" (100/210) of the older plan has no opening at its place in the newer plan: '
            "the wall is drawn through."
        )
        assert [(row["tag"], row["size"], row["side"]) for row in found.openings if row["counterpart"] == "wall"] == [
            ("WD 05", "100/210", "older")
        ]
        assert len([row for row in found.openings if row["counterpart"] == "opening"]) == 6
        named = [region for region in found.regions if 'Opening "WD 05"' in region["label"]]
        assert len(named) == 1 and len(named[0]["label"]) <= 200


def _wall(page: SheetPage, *, gap: bool, threshold: bool = False) -> None:
    """A horizontal wall 10 pt thick from x 100 to 300, with or without a 40 pt gap at x 180."""
    page.style(width=0.7)
    if gap:
        for y in (400.0, 410.0):
            page.line(100, y, 180, y)
            page.line(220, y, 300, y)
        page.line(180, 400, 180, 410)
        page.line(220, 400, 220, 410)
    else:
        page.line(100, 400, 300, 400)
        page.line(100, 410, 300, 410)
    if threshold:
        page.line(180, 405, 220, 405)


class TestAWallAtABox:
    BOX = (180.0, 841.89 - 410.0, 220.0, 841.89 - 400.0)  # shown top-down

    def test_two_faces_through_the_box_are_a_wall(self):
        page = SheetPage()
        _wall(page, gap=False)

        assert walled_through(sheet_of(page), self.BOX)

    def test_a_gap_is_an_opening_even_with_a_threshold_line_across_it(self):
        page = SheetPage()
        _wall(page, gap=True, threshold=True)

        assert not walled_through(sheet_of(page), self.BOX)

    def test_a_crossed_box_without_a_tag_near_it_is_no_tagged_opening(self):
        page = SheetPage()
        _wall(page, gap=True)
        page.style(width=0.3)
        page.line(180, 400, 220, 410)
        page.line(180, 410, 220, 400)
        page.text(800, 700, "WD 09", size=7)

        assert tagged_openings(sheet_of(page)) == []


def _tagged_box(page: SheetPage, top: float) -> None:
    page.style(width=0.3)
    page.line(180, top, 220, top + 10)
    page.line(180, top + 10, 220, top)
    page.text(190, top - 4, "F 1", size=7)


def test_a_second_opening_with_the_same_tag_where_the_older_plan_has_wall_is_still_reported():
    older, newer = SheetPage(), SheetPage()
    for page in (older, newer):
        _wall(page, gap=True)
        _tagged_box(page, 400)
    older.style(width=0.7)
    newer.style(width=0.7)
    for y in (600, 610):
        older.line(100, y, 300, y)
        newer.line(100, y, 180, y)
        newer.line(220, y, 300, y)
    _tagged_box(newer, 600)
    same = Alignment(1.0, 0.0, (0.0, 0.0), "title_block", 4, 4, 0.0)

    matches = reconcile(sheet_of(older), sheet_of(newer), same)

    assert [(match.side, match.counterpart) for match in matches] == [("newer", "wall"), ("older", "opening")]

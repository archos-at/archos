from __future__ import annotations

from dataclasses import dataclass

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import dimension

from agent.drawings.sheet_diff import Alignment
from agent.drawings.sheet_diff import NotAligned
from agent.drawings.sheet_diff import SheetDiff
from agent.drawings.sheet_diff import TooDifferent
from agent.drawings.sheet_diff import align
from agent.drawings.sheet_diff import compare
from agent.drawings.sheet_types import Sheet

PT_PER_M_AT_100 = 72 / 25.4 * 10  # one metre at 1:100 on paper, in points


@dataclass
class Plan:
    """A small floor plan in metres, drawn at a placement and a scale on an A3 sheet."""

    wall_at: float = 4.0
    door_in_wall: bool = True
    width_label: str = "3,51"
    extra_room: bool = False
    title: str = "Index C"
    door_at: float | None = None
    extra_room_at: float = 4.0

    def page(self, origin: tuple[float, float] = (120.0, 120.0), scale: float = 100.0) -> SheetPage:
        page = SheetPage()
        unit = PT_PER_M_AT_100 * 100.0 / scale

        def p(x: float, y: float) -> tuple[float, float]:
            return origin[0] + x * unit, origin[1] + y * unit

        page.style(width=0.7)
        page.rect(*p(0, 0), 10 * unit, 6 * unit)
        page.line(*p(self.wall_at, 0), *p(self.wall_at, 2.5))
        if self.door_in_wall:
            page.line(*p(self.wall_at, 2.5), *p(self.wall_at - 0.9, 3.4))
        else:
            page.line(*p(self.wall_at, 2.5), *p(self.wall_at, 3.4))
        page.line(*p(self.wall_at, 3.4), *p(self.wall_at, 6))
        page.line(*p(7.0, 0), *p(7.0, 6))
        if self.extra_room:
            page.line(*p(7.0, self.extra_room_at), *p(10.0, self.extra_room_at))
        if self.door_at is not None:
            door_symbol(page, p, self.door_at)
        for x, name in ((-0.8, "A"), (self.wall_at, "B"), (7.0, "C"), (10.8, "D")):
            page.text(*p(x, -1.0), name, size=9)
        for x, y, name in ((1.2, 3.0, "1.01 Wohnen"), (5.0, 3.0, "1.02 Zimmer"), (8.0, 1.5, "1.03 Küche")):
            page.text(*p(x, y), name, size=7)
        dimension(page, p(0, -2.0), p(3.51, -2.0), self.width_label)
        dimension(page, p(0, 7.0), p(10, 7.0), "10,00")
        page.rect(950, 40, 200, 60)
        page.text(960, 60, self.title, size=9)
        return page


def door_symbol(page: SheetPage, p, at: float, width: float = 0.8) -> None:
    bend = 0.5523 * width
    page.line(*p(at, 6.0), *p(at, 6.0 - width))
    page.curve(p(at, 6.0 - width), p(at + bend, 6.0 - width), p(at + width, 6.0 - bend), p(at + width, 6.0))


def _chain(door_at: float) -> SheetPage:
    page = Plan().page()

    def p(x: float, y: float) -> tuple[float, float]:
        return 120.0 + x * PT_PER_M_AT_100, 120.0 + y * PT_PER_M_AT_100

    stops = [0.0, 2.0, door_at, door_at + 0.8, 10.0]
    for start, end in zip(stops, stops[1:], strict=False):
        dimension(page, p(start, -3.0), p(end, -3.0), f"{end - start:.2f}".replace(".", ","))
    return page


def _sheets(older: SheetPage, newer: SheetPage) -> tuple[Sheet, Sheet]:
    return sheet_of(older), sheet_of(newer)


def _aligned(older: Sheet, newer: Sheet) -> Alignment:
    alignment = align(older, newer)
    assert isinstance(alignment, Alignment), alignment
    return alignment


def _diff(older: Sheet, newer: Sheet, ignore=()) -> SheetDiff:
    result = compare(older, newer, _aligned(older, newer), ignore)
    assert isinstance(result, SheetDiff), result
    return result


def _share_box(sheet: Sheet, box) -> tuple[float, float, float, float]:
    return box[0] / sheet.width_pt, box[1] / sheet.height_pt, box[2] / sheet.width_pt, box[3] / sheet.height_pt


class TestMoves:
    def test_a_door_moved_along_its_wall_is_measured_where_it_went(self):
        older, newer = _sheets(Plan(door_at=1.5).page(), Plan(door_at=2.6).page())

        (move,) = _diff(older, newer).moves

        assert move.shift_mm == (11.0, 0.0)
        old_door = 120 + 1.5 * PT_PER_M_AT_100
        assert move.box_before[0] == pytest.approx(old_door, abs=2)
        assert move.box_after[0] == pytest.approx(old_door + 11.0 * 72 / 25.4, abs=2)

    def test_a_door_taken_away_is_no_move(self):
        older, newer = _sheets(Plan(door_at=1.5).page(), Plan().page())

        assert _diff(older, newer).moves == ()

    def test_a_wall_moved_with_its_door_is_measured(self):
        older, newer = _sheets(Plan().page(), Plan(wall_at=4.25).page())

        assert [move.shift_mm for move in _diff(older, newer).moves] == [(2.5, 0.0)]

    def test_a_straight_line_that_moved_is_no_measured_move_since_it_could_slide_along_itself(self):
        older, newer = _sheets(Plan(extra_room=True).page(), Plan(extra_room=True, extra_room_at=4.5).page())

        diff = _diff(older, newer)

        assert diff.changes and diff.moves == ()


class TestAlign:
    def test_the_same_sheet_lines_up_on_itself(self):
        older, newer = _sheets(Plan().page(), Plan().page())
        alignment = _aligned(older, newer)
        assert alignment.source == "figures"
        assert alignment.scale == pytest.approx(1.0, abs=1e-3)
        assert alignment.rotation_deg == pytest.approx(0.0, abs=0.05)
        assert alignment.shift == pytest.approx((0.0, 0.0), abs=0.5)

    def test_a_different_blattschnitt_is_found_as_a_shift(self):
        older, newer = _sheets(Plan().page(origin=(120, 120)), Plan().page(origin=(300, 160)))
        alignment = _aligned(older, newer)
        assert alignment.scale == pytest.approx(1.0, abs=1e-3)
        # PDF y runs up, the sheet's y runs down: 180 pt right, 40 pt up.
        assert alignment.shift[0] == pytest.approx(180, abs=1.0)
        assert alignment.shift[1] == pytest.approx(-40, abs=1.0)

    def test_a_sheet_at_half_the_scale_is_found_as_a_scale(self):
        older, newer = _sheets(Plan().page(scale=100), Plan().page(scale=50, origin=(60, 60)))
        alignment = _aligned(older, newer)
        assert alignment.scale == pytest.approx(2.0, rel=0.02)

    def test_a_moved_label_does_not_pull_the_placement(self):
        older, newer = _sheets(Plan().page(), Plan(wall_at=4.25).page())
        alignment = _aligned(older, newer)
        assert "B" not in alignment.agreeing_texts
        assert alignment.shift == pytest.approx((0.0, 0.0), abs=0.5)

    def test_sheets_with_nothing_in_common_and_other_sizes_are_refused_with_a_remedy(self):
        lonely = SheetPage()
        lonely.line(10, 10, 200, 10)
        other = SheetPage(media_box=(0, 0, 595.28, 841.89))
        other.line(10, 10, 300, 300)
        result = align(sheet_of(lonely), sheet_of(other))
        assert isinstance(result, NotAligned)
        assert result.remedy

    def test_sheets_of_one_size_without_shared_figures_are_laid_on_the_page(self):
        first, second = SheetPage(), SheetPage()
        first.line(10, 10, 200, 10)
        second.line(10, 10, 200, 10)
        result = align(sheet_of(first), sheet_of(second))
        assert isinstance(result, Alignment) and result.source == "same_page"


class TestCompare:
    def test_one_sheet_against_itself_has_no_change(self):
        older, newer = _sheets(Plan().page(), Plan().page())
        diff = _diff(older, newer)
        assert diff.changes == ()

    def test_a_moved_wall_is_one_place_with_old_and_new_linework(self):
        older, newer = _sheets(Plan().page(), Plan(wall_at=4.25).page())
        diff = _diff(older, newer)
        walls = [c for c in diff.changes if c.removed_mm > 10 and c.added_mm > 10]
        assert len(walls) == 1
        x0, _, x1, _ = walls[0].box
        wall_x = 120 + 4.0 * PT_PER_M_AT_100
        assert x0 <= wall_x <= x1

    def test_a_changed_dimension_reads_old_and_new_text(self):
        older, newer = _sheets(Plan().page(), Plan(width_label="3,26").page())
        diff = _diff(older, newer)
        changed = [f for c in diff.changes for f in c.figures if f.kind == "changed"]
        assert [(f.before, f.after) for f in changed] == [("3,51", "3,26")]

    def test_a_changed_label_is_boxed_over_its_whole_text(self):
        older, newer = _sheets(Plan(title="Index B").page(), Plan(title="Index C, rooms renamed").page())
        (change,) = [c for c in _diff(older, newer).changes if c.figures]
        label = next(figure.box for figure in newer.figures if figure.text.startswith("Index C"))
        assert change.box[0] <= label[0] and change.box[2] >= label[2]

    def test_a_door_that_went_is_a_change_where_the_door_was(self):
        older, newer = _sheets(Plan().page(), Plan(door_in_wall=False).page())
        diff = _diff(older, newer)
        assert len(diff.changes) == 1
        assert diff.changes[0].removed_mm > 5

    def test_an_added_wall_is_added(self):
        older, newer = _sheets(Plan().page(), Plan(extra_room=True).page())
        diff = _diff(older, newer)
        assert [c.kind for c in diff.changes] == ["added"]

    def test_changes_are_found_through_a_different_blattschnitt(self):
        older, newer = _sheets(Plan().page(origin=(120, 120)), Plan(width_label="3,26").page(origin=(300, 160)))
        # The plan moved on the sheet and the title block did not: the title block now reads as moved.
        diff = _diff(older, newer)
        drawing = [c for c in diff.changes if all(f.after != "Index C" and f.before != "Index C" for f in c.figures)]
        assert [(f.before, f.after) for c in drawing for f in c.figures] == [("3,51", "3,26")]
        change = next(c for c in drawing if c.figures)
        before_x, after_x = change.box_before[0], change.box[0]
        assert after_x - before_x == pytest.approx(180, abs=2)

    def test_the_title_block_is_left_out_when_asked(self):
        older, newer = _sheets(Plan().page(), Plan(title="Index D").page())
        assert [f.after for c in _diff(older, newer).changes for f in c.figures] == ["Index D"]
        block = _share_box(newer, (940, newer.height_pt - 110, 1160, newer.height_pt - 30))
        ignore = [(block[0], block[1], block[2] - block[0], block[3] - block[1])]
        assert _diff(older, newer, ignore).changes == ()

    def test_a_dimension_that_grew_along_its_chain_is_one_change_and_the_next_one_only_moved(self):
        older, newer = _sheets(_chain(door_at=3.2), _chain(door_at=4.3))
        figures = [(f.kind, f.before, f.after) for c in _diff(older, newer).changes for f in c.figures]
        assert sorted(figures) == [("changed", "1,20", "2,30"), ("changed", "6,00", "4,90")]

    def test_two_unrelated_sheets_are_too_different_rather_than_a_long_list(self):
        first = Plan().page()
        second = SheetPage()
        for step in range(60):
            second.line(40 + step * 15, 40, 60 + step * 15, 800)
        result = compare(sheet_of(first), sheet_of(second), Alignment(1.0, 0.0, (0.0, 0.0), "same_page", 0, 0, 0.0))
        assert isinstance(result, TooDifferent)

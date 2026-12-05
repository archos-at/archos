from __future__ import annotations

from dataclasses import dataclass

import pytest
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from knowledge_layer_testing.sheet_fixtures import dimension

from agent.drawings import sheet_diff
from agent.knowledge import revision_items
from agent.knowledge import revision_recheck

PT_PER_M = 72 / 25.4 * 10  # one metre at 1:100 on paper, in points


@dataclass
class Plan:
    """Two units on either side of a corridor, with a grid, at 1:100 on an A3 sheet."""

    width_label: str = "3,51"
    level: str = "+6,15"
    title: str = "Index C"
    wall_at: float = 4.0
    axes_as_text: bool = True
    labels_as_text: bool = True
    origin: tuple[float, float] = (120.0, 120.0)
    scale: float = 1.0

    def page(self) -> SheetPage:
        page = SheetPage()
        unit = PT_PER_M * self.scale

        def p(x: float, y: float) -> tuple[float, float]:
            return self.origin[0] + x * unit, self.origin[1] + y * unit

        page.style(width=0.7)
        page.rect(*p(0, 0), 14 * unit, 7 * unit)
        page.line(*p(self.wall_at, 0), *p(self.wall_at, 3))
        page.line(*p(0, 3), *p(14, 3))
        page.line(*p(0, 4), *p(14, 4))
        page.line(*p(9.0, 0), *p(9.0, 3))
        page.line(*p(9.0, 4), *p(9.0, 7))
        for x, name in ((0, "1"), (4.5, "2"), (9.0, "3"), (14.0, "4")):
            if self.axes_as_text:
                page.text(*p(x, -1.2), name, size=9)
        for y, name in ((0, "A"), (3.5, "B"), (7.0, "C")):
            if self.axes_as_text:
                page.text(*p(-1.2, y), name, size=9)
        if self.labels_as_text:
            for x, y, name in ((1.0, 2.5, "Unit 1"), (10.0, 2.5, "Unit 2"), (6.0, 3.6, "Corridor")):
                page.text(*p(x, y), name, size=8)
            page.text(*p(11.0, 3.6), self.level, size=7)
            dimension(page, p(0, 8.0), p(14, 8.0), "14,00")
        dimension(page, p(0, -2.5), p(3.51, -2.5), self.width_label)
        page.rect(950, 700, 200, 60)
        page.text(960, 720, self.title, size=9)
        return page


def pdf(plan: Plan) -> bytes:
    return build_sheet_pdf([plan.page()])


def items(older: Plan, newer: Plan, marks=(), picked=None) -> dict:
    (page,) = revision_items.revision_items(pdf(older), pdf(newer), list(marks), picked)
    return page


class TestAlignedByTheTextsBothPrint:
    def test_each_unasked_place_is_one_item_and_the_title_block_is_left_out(self):
        page = items(Plan(), Plan(width_label="3,26", title="Index D"))

        assert page["state"] == "aligned" and page["alignment"]["by"] == "texts"
        assert page["alignment"]["title_block_excluded"] is True
        assert page["differences"] == 2
        (item,) = page["changes"]
        assert item["change"]["figures"][0] == {"kind": "changed", "before": "3,51", "after": "3,26"}
        assert item["guard"] == "dimension"
        before = item["before_box"]
        assert before["w"] > 0 and before["h"] > 0
        assert [before[key] for key in "xywh"] == pytest.approx([item[key] for key in "xywh"], abs=0.002)

    def test_the_place_before_is_read_on_the_older_page_in_its_own_shares(self):
        a3_width_pt, a3_height_pt = 1190.55, 841.89
        page = items(Plan(), Plan(width_label="3,26", origin=(100.0, 100.0)))

        (item,) = page["changes"]
        before = item["before_box"]
        assert before["x"] - item["x"] == pytest.approx(20 / a3_width_pt, abs=0.001)
        assert abs(before["y"] - item["y"]) == pytest.approx(20 / a3_height_pt, abs=0.001)
        assert before["w"] == pytest.approx(item["w"], abs=0.002) and before["h"] == pytest.approx(item["h"], abs=0.002)

    def test_the_axes_it_aligned_on_are_named_numbers_first(self):
        page = items(Plan(), Plan(width_label="3,26"))

        assert page["alignment"]["grid"][:4] == ["1", "2", "3", "4"]
        assert {"A", "B", "C"} <= set(page["alignment"]["grid"])
        assert page["alignment"]["max_deviation_mm"] == pytest.approx(0.0, abs=0.1)

    def test_a_changed_level_is_guarded_and_named_by_the_space_printed_nearest(self):
        page = items(Plan(), Plan(level="+6,12"))

        (item,) = page["changes"]
        assert item["guard"] == "level"
        assert item["area"] in {"Corridor", "Unit 2"}

    def test_nothing_changed_writes_no_item(self):
        page = items(Plan(), Plan())

        assert page["state"] == "aligned" and page["changes"] == [] and page["differences"] == 0


class TestAMarkThatAskedForTheChange:
    def _mark_at_dimension(self, text: str = "Change the width") -> revision_recheck.Mark:
        sheet = Plan().page()
        x, y = sheet.shown_share(120 + 1.75 * PT_PER_M, 120 - 2.5 * PT_PER_M)
        return revision_recheck.mark("m-1", 1, x - 0.03, y - 0.02, 0.06, 0.04, text)

    def test_the_place_it_points_at_answers_it_and_is_no_new_item(self):
        page = items(Plan(), Plan(width_label="3,26"), marks=[self._mark_at_dimension()])

        assert page["answers"] == [{"id": "m-1", "state": "changed_here", "placed": page["answers"][0]["placed"]}]
        assert page["changes"] == []

    def test_where_nothing_changed_at_its_place_it_says_so(self):
        page = items(Plan(), Plan(level="+6,12"), marks=[self._mark_at_dimension()])

        assert page["answers"][0]["state"] == "no_change_here"
        assert len(page["changes"]) == 1


class TestWhenTheRevisionsCannotBeLaidOnOneAnother:
    def test_axes_the_newer_sheet_does_not_print_as_text_and_another_crop_are_said(self):
        newer = Plan(
            axes_as_text=False,
            labels_as_text=False,
            origin=(60.0, 60.0),
            scale=0.8,
            title="Index D",
            width_label="2,81",
        )
        newer_page = newer.page()
        newer_page.media_box = (0.0, 0.0, 1000.0, 700.0)
        older = build_sheet_pdf([Plan().page()])

        (page,) = revision_items.revision_items(older, build_sheet_pdf([newer_page]), [])

        assert page["state"] == "failed" and page["changes"] == []
        reasons = {(row["reason"], row["side"]) for row in page["reasons"]}
        assert ("axes_unread", "newer") in reasons and ("page_size", None) in reasons

    def test_two_points_picked_on_each_align_them(self):
        older_plan, newer_plan = Plan(), Plan(origin=(60.0, 60.0), scale=0.8, width_label="2,81", axes_as_text=False)
        newer_page = newer_plan.page()
        newer_page.media_box = (0.0, 0.0, 1000.0, 700.0)
        older_page = older_plan.page()

        def corner(page: SheetPage, plan: Plan, x: float, y: float) -> tuple[float, float]:
            unit = PT_PER_M * plan.scale
            return page.shown_share(plan.origin[0] + x * unit, plan.origin[1] + y * unit)

        picked = revision_items.Picked(
            older=(corner(older_page, older_plan, 0, 0), corner(older_page, older_plan, 14, 7)),
            newer=(corner(newer_page, newer_plan, 0, 0), corner(newer_page, newer_plan, 14, 7)),
        )
        (page,) = revision_items.revision_items(
            build_sheet_pdf([older_page]), build_sheet_pdf([newer_page]), [], {1: picked}
        )

        assert page["state"] == "aligned" and page["alignment"]["by"] == "points"
        assert page["alignment"]["anchors"] >= 3
        assert any(
            item["change"]["figures"] and item["change"]["figures"][0]["after"] == "2,81" for item in page["changes"]
        )

    def test_two_points_on_one_spot_align_nothing(self):
        older, newer = Plan().page(), Plan().page()
        same = ((0.5, 0.5), (0.505, 0.5))
        (page,) = revision_items.revision_items(
            build_sheet_pdf([older]), build_sheet_pdf([newer]), [], {1: revision_items.Picked(same, same)}
        )

        assert page["state"] == "failed" and page["reasons"][0]["reason"] == "points_apart"

    def test_a_file_that_is_no_pdf_is_said_as_no_drawing(self):
        (page,) = revision_items.revision_items(b"not a pdf", b"nor this", [])

        assert page["state"] == "failed" and page["reasons"][0]["reason"] == "not_a_drawing"

    def test_a_page_that_cannot_be_read_is_said_as_such_and_the_others_are_still_compared(self, monkeypatch):
        read_page = revision_items.revision_geometry.read_page

        def page_two_breaks(data: bytes, page: int):
            if page == 2:
                raise ValueError("pdfium could not render the page")
            return read_page(data, page)

        monkeypatch.setattr(revision_items.revision_geometry, "read_page", page_two_breaks)
        older = build_sheet_pdf([Plan().page(), Plan().page()])
        newer = build_sheet_pdf([Plan(width_label="3,26").page(), Plan().page()])

        first, second = revision_items.revision_items(older, newer, [])

        assert first["state"] == "aligned" and len(first["changes"]) == 1
        assert second["state"] == "failed" and second["reasons"] == [
            {"reason": "unreadable", "side": None, "count": None}
        ]


class TestTheGuard:
    @pytest.mark.parametrize(
        ("before", "after", "guard"),
        [
            ("EI2 30", "EI2 30-C", "fire_rating"),
            (None, "T30", "fire_rating"),
            ("+6,15", "+6,12", "level"),
            ("1,80", "2,10", "dimension"),
            ("90/210", "100/210", "dimension"),
            ("3,9 m²", "3,6 m²", None),
            ("Bath", "Shower", None),
        ],
    )
    def test_bulk_noting_skips_a_fire_rating_a_level_or_a_dimension(self, before, after, guard):
        change = sheet_diff.Change(
            kind="changed",
            box=(0, 0, 1, 1),
            box_before=(0, 0, 1, 1),
            removed_mm=0,
            added_mm=0,
            figures=(sheet_diff.FigureChange("changed", before, after, (0.5, 0.5)),),
        )

        assert revision_items.guard_of(change) == guard


def test_axis_labels_read_numbers_in_order_then_letters():
    assert revision_items.axis_labels(["B", "10", "2", "A", "Unit 1", "1"]) == ["1", "2", "10", "A", "B"]

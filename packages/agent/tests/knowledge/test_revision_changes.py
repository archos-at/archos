from __future__ import annotations

import ctypes
from dataclasses import dataclass

import pypdfium2 as pdfium
import pytest
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from knowledge_layer_testing.sheet_fixtures import dimension
from pypdfium2 import raw

from agent.drawings import sheet_diff
from agent.knowledge import revision_changes
from agent.knowledge import revision_geometry
from agent.knowledge import revision_recheck

PT_PER_M = 72 / 25.4 * 10  # one metre at 1:100 on paper, in points
A3_MM = (420.0, 297.0)


@dataclass
class Plan:
    """Two units on either side of a corridor with a door, a grid and a title block, at 1:100 on an A3 sheet."""

    width_label: str = "3,51"
    level: str = "+6,15"
    title: str = "Index C"
    number: str = "A-EG-101"
    door_at: float = 1.5
    origin: tuple[float, float] = (120.0, 120.0)
    crossed_by: int = 0

    def page(self) -> SheetPage:
        page = SheetPage()

        def p(x: float, y: float) -> tuple[float, float]:
            return self.origin[0] + x * PT_PER_M, self.origin[1] + y * PT_PER_M

        page.style(width=0.7)
        page.rect(*p(0, 0), 14 * PT_PER_M, 7 * PT_PER_M)
        page.line(*p(4.0, 0), *p(4.0, 3))
        page.line(*p(0, 3), *p(14, 3))
        page.line(*p(0, 4), *p(14, 4))
        page.line(*p(9.0, 0), *p(9.0, 3))
        page.line(*p(9.0, 4), *p(9.0, 7))
        leaf = p(self.door_at, 3)
        page.line(*leaf, leaf[0], leaf[1] - 0.9 * PT_PER_M)
        page.curve(
            (leaf[0], leaf[1] - 0.9 * PT_PER_M),
            (leaf[0] + 0.5 * PT_PER_M, leaf[1] - 0.9 * PT_PER_M),
            (leaf[0] + 0.9 * PT_PER_M, leaf[1] - 0.5 * PT_PER_M),
            (leaf[0] + 0.9 * PT_PER_M, leaf[1]),
        )
        for step in range(self.crossed_by):
            page.line(*p(step * 0.35, 0), *p(14 - step * 0.35, 7))
        for x, name in ((0, "1"), (4.5, "2"), (9.0, "3"), (14.0, "4")):
            page.text(*p(x, -1.2), name, size=9)
        for y, name in ((0, "A"), (3.5, "B"), (7.0, "C")):
            page.text(*p(-1.2, y), name, size=9)
        for x, y, name in ((1.0, 2.5, "Unit 1"), (10.0, 2.5, "Unit 2"), (6.0, 3.6, "Corridor")):
            page.text(*p(x, y), name, size=8)
        page.text(*p(11.0, 3.6), self.level, size=7)
        dimension(page, p(0, 8.0), p(14, 8.0), "14,00")
        dimension(page, p(0, -2.5), p(3.51, -2.5), self.width_label)
        page.rect(950, 700, 200, 60)
        page.text(960, 740, self.number, size=9)
        page.text(960, 720, self.title, size=9)
        return page


def pdf(*plans: Plan) -> bytes:
    return build_sheet_pdf([plan.page() for plan in plans])


def one_page(older: Plan, newer: Plan, marks=()) -> dict:
    found = revision_changes.compare(pdf(older), pdf(newer), list(marks))
    (page,) = found["pages"]
    return page


def _mm(box: dict) -> tuple[float, float]:
    return box["w"] * A3_MM[0], box["h"] * A3_MM[1]


class TestEachChangeIsOneEntry:
    def test_a_changed_dimension_is_boxed_at_the_characters_that_changed(self):
        page = one_page(Plan(), Plan(width_label="3,26"))

        assert page["state"] == "aligned" and page["paired_by"] == "only"
        (change,) = page["changes"]
        assert change["kind"] == "changed" and change["guard"] == "dimension"
        assert change["figures"] == [{"kind": "changed", "before": "3,51", "after": "3,26"}]
        width, _ = _mm(change["newer_box"])
        assert width < 3.0, "the box holds „26“, not the whole label"
        assert change["older_box"]["w"] > 0 and change["found_at"] == 0

    def test_a_moved_door_and_a_changed_dimension_at_one_place_are_two_entries(self):
        page = one_page(Plan(), Plan(door_at=2.6, width_label="3,26"))

        moved, changed = page["changes"]
        assert moved["kind"] == "moved" and changed["kind"] == "changed"
        assert moved["move"]["shift_mm"] == {"x": pytest.approx(11.0, abs=0.5), "y": pytest.approx(0.0, abs=0.5)}
        assert moved["ink_before"], "the door's old swing is there to draw dashed"
        assert changed["figures"][0]["after"] == "3,26" and changed["move"] is None

    def test_the_older_ink_a_change_replaced_lies_inside_its_box_in_ten_thousandths(self):
        page = one_page(Plan(), Plan(door_at=2.6))

        change = max(page["changes"], key=lambda change: len(change["ink_before"]))
        box = change["newer_box"]
        reach = 0.01
        for x0, y0, x1, y1 in change["ink_before"]:
            mid_x, mid_y = (x0 + x1) / 2 / 10_000, (y0 + y1) / 2 / 10_000
            assert box["x"] - reach <= mid_x <= box["x"] + box["w"] + reach
            assert box["y"] - reach <= mid_y <= box["y"] + box["h"] + reach

    def test_changes_come_in_reading_order(self):
        page = one_page(Plan(), Plan(width_label="3,26", level="+6,12"))

        tops = [change["newer_box"]["y"] for change in page["changes"]]
        assert tops == sorted(tops)
        assert [change["found_at"] for change in page["changes"]] == list(range(len(tops)))

    def test_nothing_changed_lists_nothing(self):
        page = one_page(Plan(), Plan())

        assert page["state"] == "aligned" and page["changes"] == [] and page["declared"] is None


class TestTheTitleBlockIsTheDeclaredBlock:
    def test_a_new_index_is_read_and_not_listed_as_a_change(self):
        page = one_page(Plan(), Plan(title="Index D"))

        assert page["changes"] == []
        assert page["declared"]["index"] == {"before": "C", "after": "D"}
        assert page["alignment"]["title_block_excluded"] is True


class TestAPageRedrawn:
    def test_a_page_past_the_changed_share_is_redrawn_and_lists_nothing(self):
        page = one_page(Plan(), Plan(crossed_by=40))

        assert page["state"] == "redrawn" and page["changes"] == []
        assert (
            page["reasons"][0]["reason"] == "redrawn"
            and page["reasons"][0]["count"] > revision_changes.REDRAWN_SHARE * 100
        )

    def test_a_page_a_question_still_compares_is_redrawn_for_the_change_list(self):
        older, newer = Plan(), Plan(crossed_by=6)

        page = one_page(older, newer)

        assert page["state"] == "redrawn" and page["changes"] == []
        assert revision_changes.REDRAWN_SHARE * 100 < page["reasons"][0]["count"] <= sheet_diff.MAX_CHANGED_SHARE * 100
        assert revision_geometry.compare_pages(pdf(older), pdf(newer), 1) is not None


class TestAMarkupDrawnOverThePdf:
    @staticmethod
    def _with_square(data: bytes) -> bytes:
        document = pdfium.PdfDocument(data)
        page = document[0]
        annot = raw.FPDFPage_CreateAnnot(page, raw.FPDF_ANNOT_SQUARE)
        rect = raw.FS_RECTF(500.0, 400.0, 560.0, 440.0)
        raw.FPDFAnnot_SetRect(annot, ctypes.byref(rect))
        raw.FPDFPage_CloseAnnot(annot)
        out = __import__("io").BytesIO()
        document.save(out)
        return out.getvalue()

    def test_it_is_a_change_of_its_own(self):
        found = revision_changes.compare(pdf(Plan()), self._with_square(pdf(Plan())), [])

        (change,) = found["pages"][0]["changes"]
        assert change["kind"] == "markup" and change["markup"] == "square"


class TestTheAskedAnmerkungen:
    def test_one_at_the_changed_dimension_is_answered_and_the_change_stays_listed(self):
        sheet = Plan().page()
        x, y = sheet.shown_share(120 + 1.75 * PT_PER_M, 120 - 2.5 * PT_PER_M)
        mark = revision_recheck.mark("m-1", 1, x - 0.03, y - 0.02, 0.06, 0.04, "Change the width")

        page = one_page(Plan(), Plan(width_label="3,26"), marks=[mark])

        assert page["answers"][0]["id"] == "m-1" and page["answers"][0]["state"] == "changed_here"
        assert len(page["changes"]) == 1


class TestSheetsArePairedByTheirDrawingNumber:
    def test_an_inserted_and_a_reordered_sheet_pair_by_number_and_the_new_one_came(self):
        older = pdf(Plan(number="A-EG-101"), Plan(number="A-OG-102"), Plan(number="A-DG-103"))
        newer = pdf(Plan(number="A-EG-101"), Plan(number="A-KG-100"), Plan(number="A-DG-103"), Plan(number="A-OG-102"))

        pairing = revision_changes.pair_sheets(older, newer)

        assert {(pair.older, pair.newer) for pair in pairing.pairs} == {(1, 1), (2, 4), (3, 3)}
        assert {pair.by for pair in pairing.pairs} == {"number"}
        assert pairing.came == (2,) and pairing.went == ()

    def test_a_sheet_that_went_is_named(self):
        found = revision_changes.compare(pdf(Plan(), Plan(number="A-OG-102")), pdf(Plan()), [])

        assert found["went"] == [{"page": 2, "number": "A-OG-102"}] and found["pairs"] == 1

    def test_every_pair_runs_in_slices_and_none_is_cut(self):
        older = pdf(*(Plan(number=f"A-{n:03d}") for n in range(1, 4)))
        newer = pdf(*(Plan(number=f"A-{n:03d}", width_label="3,26") for n in range(1, 4)))

        first = revision_changes.compare(older, newer, [], start=0, count=2)
        rest = revision_changes.compare(older, newer, [], start=2, count=2)

        assert first["pairs"] == 3
        assert [page["newer_page"] for page in first["pages"] + rest["pages"]] == [1, 2, 3]


class TestAPageThatRunsTooLong:
    def test_it_fails_as_too_heavy_with_that_reason(self):
        found = revision_changes.compare(pdf(Plan()), pdf(Plan(width_label="3,26")), [], page_limit=0.0)

        (page,) = found["pages"]
        assert page["state"] == "failed" and page["reasons"][0]["reason"] == "too_heavy"


class TestTheGuard:
    @pytest.mark.parametrize(
        ("texts", "guard"),
        [
            (["EI2 30", "EI2 30-C"], "fire_rating"),
            (["T30"], "fire_rating"),
            (["+6,15", "+6,12"], "level"),
            (["- 2.65 = 481.613", "- 2.80 = 481.613"], "level"),
            (["OKBr. = -0.75", "OKBr. = -0.60"], "level"),
            (["1,80", "2,10"], "dimension"),
            (["90/210", "100/210"], "dimension"),
            (["3,9 m²", "3,6 m²"], None),
            (["Bath", "Shower"], None),
            (["Top 4"], None),
        ],
    )
    def test_the_guard_is_read_from_what_the_value_prints(self, texts, guard):
        assert revision_changes.guard_of(texts) == guard

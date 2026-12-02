from __future__ import annotations

import pytest

from agent.common.decisions import Decision
from agent.knowledge import revision_recheck as recheck
from agent.knowledge.revision_geometry import GeometricChanges

SHIFTED = [1.0, 0.0, 0.0, 1.0, 0.1, 0.05]


def _changes(regions=(), matrix=None) -> GeometricChanges:
    return GeometricChanges(
        regions=tuple(regions), summary=(), matrix=matrix or [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], anchors=4, facts={}
    )


def _region(x, y, w, h, label="Lines changed", markup=None) -> dict:
    change = {"figures": [], "more_figures": 0, "lines": "changed", "markup": markup}
    return {"page": 1, "x": x, "y": y, "w": w, "h": h, "label": label, "change": change}


def _said(verdict: str, probabilities: dict[str, float]) -> Decision:
    return Decision(answers={"verdict": {"type": "choice", "choice": verdict, "probabilities": probabilities}})


class TestThePlace:
    def test_a_pin_is_rechecked_as_a_small_place_around_it(self):
        found = recheck.mark("a", 1, 0.5, 0.5, 0, 0, "Tür?")

        assert found.box == pytest.approx((0.49, 0.49, 0.51, 0.51))

    def test_the_note_is_one_bounded_line(self):
        found = recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "Zeile eins\nZeile zwei " + "x" * 400)

        assert "\n" not in found.text and len(found.text) == recheck.MAX_NOTE

    def test_the_place_follows_the_sheet_when_it_moved(self):
        found = recheck.mark("a", 1, 0.2, 0.2, 0.1, 0.1, "")

        said = recheck.geometric(found, _changes(matrix=SHIFTED))

        assert said["placed"] == {"page": 1, "x": 0.3, "y": 0.25, "w": 0.1, "h": 0.1}

    def test_a_place_pushed_off_the_newer_sheet_is_gone_without_a_model(self):
        found = recheck.mark("a", 1, 0.95, 0.5, 0.04, 0.04, "")

        said = recheck.geometric(found, _changes(matrix=SHIFTED))

        assert said["verdict"] == "gone" and said["placed"] is None and said["method"] == "geometry"


class TestTheGate:
    def test_nothing_changed_at_the_place_is_still_there_deterministically(self):
        found = recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "Maß prüfen")

        said = recheck.geometric(found, _changes([_region(0.6, 0.6, 0.1, 0.1)]))

        assert said == {
            "id": "a",
            "placed": {"page": 1, "x": 0.1, "y": 0.1, "w": 0.1, "h": 0.1},
            "changed": False,
            "verdict": "still",
            "sure": None,
            "method": "geometry",
            "reason": None,
        }

    def test_a_change_over_the_place_asks_to_check_it(self):
        found = recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "")

        said = recheck.geometric(found, _changes([_region(0.15, 0.15, 0.2, 0.2)]))

        assert said["changed"] is True and said["verdict"] == "changed"

    def test_a_new_markup_over_the_place_is_no_change_to_the_drawing(self):
        found = recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "")

        said = recheck.geometric(found, _changes([_region(0.15, 0.15, 0.2, 0.2, markup="ink")]))

        assert said["verdict"] == "still"


class TestTheVerdict:
    @pytest.mark.parametrize("verdict", ["fixed", "still", "changed", "gone"])
    def test_a_sure_answer_is_taken(self, verdict):
        assert recheck.verdict_of(_said(verdict, {verdict: 0.8})) == (verdict, 0.8)

    @pytest.mark.parametrize("verdict", ["fixed", "gone"])
    def test_an_unsure_fixed_or_gone_is_never_said_and_asks_to_check(self, verdict):
        said = recheck.verdict_of(_said(verdict, {verdict: 0.4, "changed": 0.35, "still": 0.25}))

        assert said == ("changed", 0.35)

    @pytest.mark.parametrize("decision", [None, Decision(answers={}), "unknown"])
    def test_no_answer_or_a_foreign_one_is_none(self, decision):
        if decision == "unknown":
            decision = _said("maybe", {"maybe": 1.0})
        assert recheck.verdict_of(decision) is None

    def test_a_missing_answer_keeps_the_geometry(self):
        found = recheck.answer(
            recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, ""), placed=(0.1, 0.1, 0.2, 0.2), changed=True, verdict="changed"
        )

        assert recheck.judged(found, None) is found
        assert recheck.judged(found, _said("fixed", {"fixed": 0.9}))["method"] == "decision"


def _floor_plan(width_label: str = "3,51", wall_at: float = 4.0) -> bytes:
    from knowledge_layer_testing.sheet_fixtures import SheetPage
    from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
    from knowledge_layer_testing.sheet_fixtures import dimension

    page, unit = SheetPage(), 72 / 25.4 * 10

    def p(x, y):
        return 120.0 + x * unit, 120.0 + y * unit

    page.style(width=0.7)
    page.rect(*p(0, 0), 10 * unit, 6 * unit)
    page.line(*p(wall_at, 0), *p(wall_at, 6))
    page.line(*p(7.0, 0), *p(7.0, 6))
    for x, name in ((-0.8, "A"), (wall_at, "B"), (7.0, "C"), (10.8, "D")):
        page.text(*p(x, -1.0), name, size=9)
    for x, y, name in ((1.2, 3.0, "1.01 Wohnen"), (5.0, 3.0, "1.02 Zimmer"), (8.0, 1.5, "1.03 Küche")):
        page.text(*p(x, y), name, size=7)
    dimension(page, p(0, -2.0), p(3.51, -2.0), width_label)
    dimension(page, p(0, 7.0), p(10, 7.0), "10,00")
    return build_sheet_pdf([page])


@pytest.fixture
def looked(monkeypatch):
    calls: dict = {"states": [], "answers": []}

    async def decide_many(states, questions, **kwargs):
        calls["states"].append(states)
        calls["slot"] = kwargs.get("slot")
        return calls["answers"][: len(states)] or [None] * len(states)

    monkeypatch.setattr(recheck.decisions, "decide_many", decide_many)
    return calls


class TestTheDrawings:
    async def test_only_a_changed_place_is_shown_to_the_model_with_both_crops_and_the_note(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        changes = recheck_page(older, newer).regions[0]
        marks = [
            recheck.mark("dim", 1, changes["x"], changes["y"], changes["w"], changes["h"], "3,51 zu knapp"),
            recheck.mark("far", 1, 0.9, 0.9, 0.02, 0.02, "Legende"),
        ]
        looked["answers"].append(_said("fixed", {"fixed": 0.9}))

        said = await recheck.recheck(older, newer, marks, look=True)

        (states,) = looked["states"]
        assert looked["slot"] == "revision:recheck"
        assert len(states) == 1 and [part["type"] for part in states[0]] == ["text", "image_url", "image_url"]
        assert "3,51 zu knapp" in states[0][0]["text"]
        assert [(s["id"], s["verdict"], s["method"]) for s in said] == [
            ("dim", "fixed", "decision"),
            ("far", "still", "geometry"),
        ]

    async def test_with_the_model_off_a_changed_place_stays_changed_never_invented(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        region = recheck_page(older, newer).regions[0]
        marks = [recheck.mark("dim", 1, region["x"], region["y"], region["w"], region["h"], "")]

        said = await recheck.recheck(older, newer, marks, look=True)

        assert said[0]["verdict"] == "changed" and said[0]["sure"] is None and said[0]["method"] == "geometry"

    async def test_without_leave_to_look_no_model_is_asked(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        region = recheck_page(older, newer).regions[0]
        marks = [recheck.mark("dim", 1, region["x"], region["y"], region["w"], region["h"], "")]

        said = await recheck.recheck(older, newer, marks, look=False)

        assert looked["states"] == [] and said[0]["verdict"] == "changed"

    async def test_a_page_the_files_do_not_have_and_a_file_that_is_no_pdf_say_why(self, looked):
        older = _floor_plan()
        marks = [recheck.mark("p2", 2, 0.1, 0.1, 0.1, 0.1, "")]

        assert (await recheck.recheck(older, older, marks, look=True))[0]["reason"] == "page_missing"
        assert (await recheck.recheck(b"no pdf", older, marks, look=True))[0]["reason"] == "not_a_drawing"

    async def test_sheets_that_cannot_be_laid_on_one_another_have_no_verdict(self, looked):
        from knowledge_layer_testing.sheet_fixtures import SheetPage
        from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

        empty = build_sheet_pdf([SheetPage()])
        said = await recheck.recheck(empty, empty, [recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "")], look=True)

        assert said[0]["verdict"] is None and said[0]["reason"] == "not_aligned" and said[0]["placed"] is None


def recheck_page(older: bytes, newer: bytes) -> GeometricChanges:
    from agent.knowledge.revision_geometry import compare_pages

    found = compare_pages(older, newer, 1)
    assert found is not None
    return found

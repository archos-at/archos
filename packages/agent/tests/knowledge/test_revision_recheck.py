from __future__ import annotations

import pytest

from agent.common.decisions import Decision
from agent.knowledge import revision_geometry
from agent.knowledge import revision_place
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

    @pytest.mark.parametrize("sure", [0.5, 0.59])
    def test_a_fixed_about_as_likely_as_changed_is_unclear_and_asks_to_check(self, sure):
        said = recheck.verdict_of(_said("fixed", {"fixed": sure, "changed": round(1 - sure, 2)}))

        assert said == ("changed", round(1 - sure, 2))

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


def _floor_plan(width_label: str = "3,51", wall_at: float = 4.0, door_at: float | None = None) -> bytes:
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
    if door_at is not None:
        page.line(*p(door_at, 6.0), *p(door_at, 5.2))
        page.curve(p(door_at, 5.2), p(door_at + 0.44, 5.2), p(door_at + 0.8, 5.56), p(door_at + 0.8, 6.0))
    return build_sheet_pdf([page])


def _hotel(changed: int) -> tuple[bytes, list[recheck.Mark]]:
    from knowledge_layer_testing.sheet_fixtures import SheetPage
    from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

    page, marks = SheetPage(), []
    page.style(width=0.7)
    for room in range(48):
        x, y = 80.0 + room % 8 * 130, 80.0 + room // 8 * 110
        page.rect(x, y, 120, 100)
        page.text(x + 8, y + 80, f"Room {room + 101}", size=7)
        page.text(x + 50, y + 40, f"{5 if room < changed else 3},{room + 10}", size=8)
        left, top = page.shown_share(x + 48, y + 50)
        right, bottom = page.shown_share(x + 80, y + 36)
        marks.append(recheck.mark(f"room-{room}", 1, left, top, right - left, bottom - top, ""))
    return build_sheet_pdf([page]), marks


def _door_place(door_at: float) -> tuple[float, float, float, float]:
    from knowledge_layer_testing.sheet_fixtures import A3_LANDSCAPE

    unit, (width, height) = 72 / 25.4 * 10, A3_LANDSCAPE
    left, top = (120.0 + door_at * unit) / width, 1 - (120.0 + 6.0 * unit) / height
    return left, top, 0.8 * unit / width, 0.8 * unit / height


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

        said = await recheck.recheck(older, newer, marks, look=True, organization_id=None)

        (states,) = looked["states"]
        assert looked["slot"] == "revision:recheck"
        assert len(states) == 1 and [part["type"] for part in states[0]] == ["text", "image_url", "image_url"]
        assert "3,51 zu knapp" in states[0][0]["text"]
        assert [(s["id"], s["verdict"], s["method"]) for s in said] == [
            ("dim", "fixed", "decision"),
            ("far", "still", "geometry"),
        ]

    async def test_a_page_with_more_changes_than_are_listed_still_finds_the_one_under_every_note(self, looked):
        (older, marks), (newer, _) = _hotel(changed=0), _hotel(changed=44)

        said = await recheck.recheck(older, newer, marks, look=False, organization_id=None)

        assert [answer["verdict"] for answer in said] == ["changed"] * 44 + ["still"] * 4
        assert len(recheck_page(older, newer).shown) == revision_geometry.MAX_REGIONS

    async def test_a_door_moved_away_from_the_note_is_shown_where_it_went_with_the_measured_shift(self, looked):
        older, newer = _floor_plan(door_at=1.5), _floor_plan(door_at=2.6)
        marks = [recheck.mark("door", 1, *_door_place(1.5), "Tür schlägt gegen den Waschtisch, nach Osten versetzen")]
        looked["answers"].append(_said("fixed", {"fixed": 0.9}))

        said = await recheck.recheck(older, newer, marks, look=True, organization_id=None)

        ((state,),) = looked["states"]
        assert "drawn again, the same, 11.0 mm to the right on the sheet" in state[0]["text"]
        assert "with north up, as plans usually are, that is east." in state[0]["text"]
        framed_at_the_old_place = self._newer_crop(newer, recheck.on_sheet(marks[0].box), framed=marks[0].box)
        assert state[2]["image_url"]["url"] != framed_at_the_old_place
        assert (said[0]["verdict"], said[0]["sure"]) == ("fixed", 0.9)
        moved_to = _door_place(2.6)
        assert said[0]["placed"]["x"] == pytest.approx(moved_to[0], abs=0.01)
        assert said[0]["placed"]["x"] > marks[0].box[0] + 0.02

    async def test_a_place_that_changed_without_a_move_names_no_move(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        region = recheck_page(older, newer).regions[0]
        marks = [recheck.mark("dim", 1, region["x"], region["y"], region["w"], region["h"], "")]

        await recheck.recheck(older, newer, marks, look=True, organization_id=None)

        ((state,),) = looked["states"]
        assert "Measured from the files" not in state[0]["text"]

    @staticmethod
    def _newer_crop(pdf: bytes, where, framed) -> str:
        from agent.knowledge import revision_crops as crops

        return recheck.decisions.image_part(crops.crop(crops.render(pdf, 1), crops.padded(where), framed))["image_url"][
            "url"
        ]

    async def test_with_the_model_off_a_changed_place_stays_changed_never_invented(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        region = recheck_page(older, newer).regions[0]
        marks = [recheck.mark("dim", 1, region["x"], region["y"], region["w"], region["h"], "")]

        said = await recheck.recheck(older, newer, marks, look=True, organization_id=None)

        assert said[0]["verdict"] == "changed" and said[0]["sure"] is None and said[0]["method"] == "geometry"

    async def test_without_leave_to_look_no_model_is_asked(self, looked):
        older, newer = _floor_plan(), _floor_plan(width_label="3,26")
        region = recheck_page(older, newer).regions[0]
        marks = [recheck.mark("dim", 1, region["x"], region["y"], region["w"], region["h"], "")]

        said = await recheck.recheck(older, newer, marks, look=False, organization_id=None)

        assert looked["states"] == [] and said[0]["verdict"] == "changed"

    async def test_a_page_the_files_do_not_have_and_a_file_that_is_no_pdf_say_why(self, looked):
        older = _floor_plan()
        marks = [recheck.mark("p2", 2, 0.1, 0.1, 0.1, 0.1, "")]

        (missing,) = await recheck.recheck(older, older, marks, look=True, organization_id=None)
        (unread,) = await recheck.recheck(b"no pdf", older, marks, look=True, organization_id=None)

        assert (missing["reason"], unread["reason"]) == ("page_missing", "not_a_drawing")

    async def test_sheets_that_cannot_be_laid_on_one_another_have_no_verdict(self, looked):
        from knowledge_layer_testing.sheet_fixtures import SheetPage
        from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

        empty = build_sheet_pdf([SheetPage()])
        said = await recheck.recheck(
            empty, empty, [recheck.mark("a", 1, 0.1, 0.1, 0.1, 0.1, "")], look=True, organization_id=None
        )

        assert said[0]["verdict"] is None and said[0]["reason"] == "not_aligned" and said[0]["placed"] is None


def recheck_page(older: bytes, newer: bytes) -> GeometricChanges:
    from agent.knowledge.revision_geometry import compare_pages

    found = compare_pages(older, newer, 1)
    assert found is not None
    return found


class TestTheMoveAtAPlace:
    def _move(self, before, shift_mm=(11.0, 0.0)) -> revision_geometry.Moved:
        after = (before[0] + 0.03, before[1], before[2] + 0.03, before[3])
        return revision_geometry.Moved(before, after, shift_mm)

    def test_the_move_that_took_the_most_of_the_place_is_the_one(self):
        near, most = self._move((0.18, 0.1, 0.21, 0.2)), self._move((0.1, 0.1, 0.2, 0.2))

        assert recheck.moved_from((0.1, 0.1, 0.2, 0.2), [near, most]) is most
        assert recheck.moved_from((0.5, 0.5, 0.6, 0.6), [near, most]) is None

    @pytest.mark.parametrize(
        ("shift", "words"),
        [
            ((11.0, 0.0), "11.0 mm to the right"),
            ((-3.0, 4.5), "3.0 mm to the left and 4.5 mm down"),
            ((0.2, -2), "2.0 mm up"),
        ],
    )
    def test_the_shift_is_said_in_sheet_directions(self, shift, words):
        assert recheck.heading(shift) == words

    @pytest.mark.parametrize(
        ("shift", "towards"),
        [((11.0, 0.0), "east"), ((-3.0, 4.5), "south-west"), ((0.2, -2), "north"), ((0.1, 0.1), None)],
    )
    def test_the_shift_is_also_said_as_a_compass_direction_for_a_north_up_sheet(self, shift, towards):
        assert recheck.compass(shift) == towards


class TestFindingALostPlace:
    def _search(self, **over) -> revision_place.Search:
        fields = {"page": 1, "box": (0.4, 0.4, 0.45, 0.45), "note": "Tür?", "center": (0.425, 0.425)}
        return revision_place.Search(**{**fields, **over})

    def test_the_candidates_start_where_the_place_is_expected_and_stay_on_the_sheet(self):
        found = revision_place.candidates(self._search())

        assert found[0] == pytest.approx((0.4, 0.4, 0.45, 0.45))
        assert len(found) == revision_place.MAX_CANDIDATES
        assert all(0 <= (b[0] + b[2]) / 2 <= 1 and 0 <= (b[1] + b[3]) / 2 <= 1 for b in found)

    def test_changed_places_come_first(self):
        changed = (0.7, 0.1, 0.8, 0.2)

        assert revision_place.candidates(self._search(changed=(changed,)))[0] == changed

    def test_every_option_shows_its_crop_and_none_is_one_of_them(self):
        from PIL import Image

        newer = Image.new("L", (1000, 700), 255)

        criteria = revision_place.question(newer, [(0.1, 0.1, 0.2, 0.2), (0.5, 0.5, 0.6, 0.6)])["place"]["criteria"]

        assert set(criteria) == {"c0", "c1", "none"}
        assert [part["type"] for part in criteria["c1"]] == ["text", "image_url"]
        assert criteria["c1"][1]["image_url"]["url"].startswith("data:image/png;base64,")
        assert isinstance(criteria["none"], str)

    @pytest.mark.parametrize(
        ("pick", "sure", "expected"),
        [("c1", 0.8, ((0.5, 0.5, 0.6, 0.6), 0.8)), ("none", 0.9, None), ("c1", 0.3, None), ("c7", 0.9, None)],
    )
    def test_the_choice_is_taken_only_when_sure_and_real(self, pick, sure, expected):
        decision = Decision(answers={"place": {"type": "choice", "choice": pick, "probabilities": {pick: sure}}})

        assert revision_place.chosen(decision, [(0.1, 0.1, 0.2, 0.2), (0.5, 0.5, 0.6, 0.6)]) == expected

    def test_a_place_off_the_moved_sheet_is_searched_near_where_it_went_and_among_the_changes(self):
        found = recheck.mark("a", 1, 0.95, 0.5, 0.04, 0.04, "")

        search = recheck.search_for(found, _changes([_region(0.6, 0.6, 0.1, 0.1)], matrix=SHIFTED))

        assert search.center == (1.0, pytest.approx(0.57))
        assert search.changed == ((0.6, 0.6, pytest.approx(0.7), pytest.approx(0.7)),)


@pytest.fixture
def by_slot(monkeypatch):
    calls: dict = {"place": [], "verdict": [], "answers": {}}

    async def decide_many(states, questions, **kwargs):
        slot = kwargs["slot"]
        calls["place" if slot == revision_place.SLOT else "verdict"].append((states, questions))
        return [calls["answers"].get(slot)] * len(states)

    monkeypatch.setattr(recheck.decisions, "decide_many", decide_many)
    return calls


def _choice(key: str, pick: str, sure: float) -> Decision:
    return Decision(answers={key: {"type": "choice", "choice": pick, "probabilities": {pick: sure}}})


class TestSheetsThatCannotBeLaid:
    @pytest.fixture
    def unaligned(self) -> bytes:
        from knowledge_layer_testing.sheet_fixtures import SheetPage
        from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

        return build_sheet_pdf([SheetPage()])

    async def test_the_model_finds_the_place_among_image_options_then_says_what_became_of_it(self, unaligned, by_slot):
        by_slot["answers"][revision_place.SLOT] = _choice("place", "c0", 0.9)
        by_slot["answers"][recheck.SLOT] = _said("still", {"still": 0.7})
        marks = [recheck.mark("a", 1, 0.4, 0.4, 0.05, 0.05, "Tür?")]

        (said,) = await recheck.recheck(unaligned, unaligned, marks, look=True, organization_id=None)

        ((states, questions),) = by_slot["place"]
        assert [part["type"] for part in states[0]] == ["text", "image_url"]
        options = questions["place"]["criteria"]
        assert len(options) == revision_place.MAX_CANDIDATES + 1
        shown = [value[1]["type"] for key, value in options.items() if key != revision_place.NONE]
        assert shown == ["image_url"] * revision_place.MAX_CANDIDATES
        assert said["placed"] == {"page": 1, "x": 0.4, "y": 0.4, "w": 0.05, "h": 0.05}
        assert (said["verdict"], said["method"], said["reason"]) == ("still", "decision", None)
        assert len(by_slot["verdict"]) == 1

    async def test_none_of_them_leaves_the_mark_without_a_verdict(self, unaligned, by_slot):
        by_slot["answers"][revision_place.SLOT] = _choice("place", "none", 0.9)
        marks = [recheck.mark("a", 1, 0.4, 0.4, 0.05, 0.05, "")]

        (said,) = await recheck.recheck(unaligned, unaligned, marks, look=True, organization_id=None)

        assert (said["verdict"], said["reason"], said["placed"]) == (None, "not_aligned", None)
        assert by_slot["verdict"] == []

    async def test_without_leave_to_look_nothing_is_searched(self, unaligned, by_slot):
        marks = [recheck.mark("a", 1, 0.4, 0.4, 0.05, 0.05, "")]

        (said,) = await recheck.recheck(unaligned, unaligned, marks, look=False, organization_id=None)

        assert by_slot["place"] == [] and said["reason"] == "not_aligned"

    async def test_a_placed_mark_whose_verdict_did_not_come_stays_changed(self, unaligned, by_slot):
        by_slot["answers"][revision_place.SLOT] = _choice("place", "c3", 0.8)
        marks = [recheck.mark("a", 1, 0.4, 0.4, 0.05, 0.05, "")]

        (said,) = await recheck.recheck(unaligned, unaligned, marks, look=True, organization_id=None)

        assert (said["verdict"], said["method"]) == ("changed", "decision") and said["placed"] is not None

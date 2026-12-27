from __future__ import annotations

import io

import pytest

from agent.common.decisions import Decision
from agent.knowledge import site_photo_check as check
from agent.knowledge.revision_recheck import mark


def _png(width: int, height: int, mode: str = "RGB") -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new(mode, (width, height), "white").save(buffer, "PNG")
    return buffer.getvalue()


def _size(png: bytes) -> tuple[int, int]:
    from PIL import Image

    with Image.open(io.BytesIO(png)) as opened:
        return opened.size


def _shown(index: int) -> check.Shown:
    return check.Shown(mark(f"a{index}", 1, 0.1, 0.1, 0.1, 0.1, f"Note {index}"), _png(300, 300, "L"))


def _picked(pick: str, sure: float) -> Decision:
    return Decision(answers={"mark": {"type": "choice", "choice": pick, "probabilities": {pick: sure}}})


def _said(verdict: str, probabilities: dict[str, float]) -> Decision:
    return Decision(answers={"verdict": {"type": "choice", "choice": verdict, "probabilities": probabilities}})


class TestThePictures:
    @pytest.mark.parametrize(("width", "height"), [(4032, 3024), (200, 150), (1000, 40), (6000, 6000), (600, 400)])
    def test_every_image_is_inside_the_model_s_bounds(self, width, height):
        from PIL import Image

        width_out, height_out = _size(check.sized(Image.new("RGB", (width, height), "white")))

        assert check.MIN_SIDE_PX <= min(width_out, height_out)
        assert max(width_out, height_out) <= check.MAX_SIDE_PX

    def test_a_phone_photo_is_turned_upright_by_its_exif(self):
        from PIL import Image

        buffer = io.BytesIO()
        exif = Image.Exif()
        exif[0x0112] = 6
        Image.new("RGB", (800, 400), "white").save(buffer, "JPEG", exif=exif)

        width, height = _size(check.photo(buffer.getvalue()))

        assert height > width

    def test_a_file_that_is_no_picture_is_none(self):
        assert check.photo(b"%PDF-1.7 not a photo") is None

    def test_the_plan_crop_frames_the_mark(self):
        from PIL import Image

        page = Image.new("L", (6000, 4000), "white")

        item = check.shown(page, mark("a", 1, 0.5, 0.5, 0, 0, "Tür?"))

        assert item.mark.id == "a" and check.MIN_SIDE_PX <= min(_size(item.crop))


class TestWhichMark:
    def test_each_mark_is_an_option_with_its_note_and_its_crop_and_none_closes_the_list(self):
        criteria = check.which_question([_shown(0), _shown(1)])["mark"]["criteria"]

        assert list(criteria) == ["m0", "m1", check.NONE]
        note, crop = criteria["m1"]
        assert note == {"type": "text", "text": "Mark 2: Note 1"}
        assert crop["type"] == "image_url"
        assert criteria[check.NONE] == check.NOT_SHOWN

    @pytest.mark.parametrize(
        ("decision", "expected"),
        [
            (_picked("m1", 0.71), ("a1", 0.71)),
            (_picked("m1", 0.49), None),
            (_picked("none", 0.95), None),
            (_picked("m7", 0.9), None),
            (None, None),
        ],
    )
    def test_a_pick_counts_only_at_half_or_more(self, decision, expected):
        found = check.picked(decision, [_shown(0), _shown(1)])

        assert (found[0].mark.id, found[1]) == expected if expected else found is None


class TestTheVerdict:
    @pytest.mark.parametrize("verdict", ["fixed", "still", "unclear"])
    def test_a_sure_answer_is_taken(self, verdict):
        assert check.verdict_of(_said(verdict, {verdict: 0.8})) == (verdict, 0.8)

    @pytest.mark.parametrize("verdict", ["fixed", "still"])
    def test_an_unsure_fixed_or_still_is_said_as_check_it(self, verdict):
        assert check.verdict_of(_said(verdict, {verdict: 0.45, "unclear": 0.4})) == ("unclear", 0.4)

    def test_no_answer_is_check_it(self):
        assert check.verdict_of(None) == ("unclear", None)
        assert check.verdict_of(_said("maybe", {"maybe": 1.0})) == ("unclear", None)

    def test_the_state_is_the_note_then_the_plan_as_it_was_then_the_photo_each_image_named(self):
        item = _shown(3)

        state = check.verdict_state(_png(300, 300), item)

        assert state[0] == {"type": "text", "text": "The note on the plan: Note 3"}
        assert state[1:] == [
            {"type": "text", "text": check.PLAN_LABEL},
            check.decisions.image_part(item.crop),
            {"type": "text", "text": check.PHOTO_LABEL},
            check.decisions.image_part(_png(300, 300)),
        ]

    def test_the_plan_is_said_to_show_the_place_before_and_never_to_be_the_building_now(self):
        instructions = check.VERDICT_QUESTIONS["verdict"]["instructions"]

        assert "when the note was written" in check.PLAN_LABEL and "no evidence of what is built" in check.PLAN_LABEL
        assert "later" in check.PHOTO_LABEL
        assert "from the photo alone" in instructions
        assert check.VERDICTS["still"].startswith("The photo itself")


@pytest.fixture
def asked(monkeypatch):
    calls: dict = {"which": [], "verdict": [], "picks": {}, "verdicts": []}

    async def decide(state, questions, **kwargs):
        calls["which"].append((questions, kwargs["slot"]))
        options = list(questions["mark"]["criteria"])
        return calls["picks"].get(len(calls["which"]) - 1, _picked(options[-1], 0.9))

    async def decide_many(states, questions, **kwargs):
        calls["verdict"].append((states, kwargs["slot"]))
        return calls["verdicts"][: len(states)] or [None] * len(states)

    monkeypatch.setattr(check.decisions, "decide", decide)
    monkeypatch.setattr(check.decisions, "decide_many", decide_many)
    return calls


class TestTheCheck:
    async def test_more_marks_than_a_batch_are_asked_in_batches_of_24(self, asked):
        await check.check(b"photo", [_shown(index) for index in range(50)], organization_id=None)

        assert [len(q["mark"]["criteria"]) for q, _ in asked["which"]] == [25, 25, 3]
        assert {slot for _, slot in asked["which"]} == {check.SLOT_WHICH}

    async def test_only_the_marks_the_photo_shows_get_a_verdict(self, asked):
        asked["picks"] = {0: _picked("m3", 0.8), 1: _picked("m0", 0.6)}
        asked["verdicts"] = [_said("fixed", {"fixed": 0.9}), _said("still", {"still": 0.7})]

        said = await check.check(b"photo", [_shown(index) for index in range(30)], organization_id=None)

        assert said == {
            "marks": [
                {"id": "a3", "concerns": 0.8, "verdict": "fixed", "sure": 0.9},
                {"id": "a24", "concerns": 0.6, "verdict": "still", "sure": 0.7},
            ],
            "asked": 30,
            "decided": True,
        }
        ((states, slot),) = asked["verdict"]
        assert slot == check.SLOT_VERDICT and len(states) == 2

    async def test_a_photo_that_shows_none_asks_no_verdict(self, asked):
        said = await check.check(b"photo", [_shown(0)], organization_id=None)

        assert said == {"marks": [], "asked": 1, "decided": True}
        assert asked["verdict"] == []

    async def test_a_decision_that_did_not_run_is_not_said_as_none(self, monkeypatch):
        async def decide(state, questions, **kwargs):
            return None

        monkeypatch.setattr(check.decisions, "decide", decide)

        said = await check.check(b"photo", [_shown(0)], organization_id=None)

        assert said == {"marks": [], "asked": 1, "decided": False}

    async def test_a_picked_mark_whose_verdict_did_not_run_is_check_it(self, asked):
        asked["picks"] = {0: _picked("m0", 0.9)}

        said = await check.check(b"photo", [_shown(0)], organization_id=None)

        assert said["marks"] == [{"id": "a0", "concerns": 0.9, "verdict": "unclear", "sure": None}]


class TestEveryCallIsTraced:
    async def test_each_question_is_a_langfuse_generation_under_its_slot_and_no_picture_is_traced(self, monkeypatch):
        from agent.common import decisions

        spans: list[tuple[str, dict, dict]] = []
        monkeypatch.setattr(
            "agent.observability.decision_trace.emit_decision_span",
            lambda slot, body_in, body_out: spans.append((slot, body_in, body_out)),
        )

        async def endpoint(organization_id):
            return decisions._Endpoint(url="https://openrouter.ai/api/alpha/decisions", api_key="k", model="m"), None

        async def post(endpoint, state, questions, *, timeout, client, on_failure=None):
            assert decisions._shows_images(state)
            if "mark" in questions:
                return decisions._Outcome(decision=_picked("m0", 0.9))
            return decisions._Outcome(decision=_said("fixed", {"fixed": 0.8}))

        monkeypatch.setattr(decisions, "_endpoint", endpoint)
        monkeypatch.setattr(decisions, "_post", post)
        monkeypatch.setattr(decisions, "_record", lambda slot, detail: None)

        said = await check.check(_png(400, 300), [_shown(0)], organization_id=None)

        assert said["marks"] == [{"id": "a0", "concerns": 0.9, "verdict": "fixed", "sure": 0.8}]
        assert [slot for slot, _, _ in spans] == [check.SLOT_WHICH, check.SLOT_VERDICT]
        assert spans[0][1] == {"questions": ["mark"], "states": 1}
        assert "base64" not in repr(spans)

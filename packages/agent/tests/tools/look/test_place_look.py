from __future__ import annotations

import base64
import io

import pytest
from agent_testing import look
from agent_testing.canvas import DOCUMENT
from agent_testing.file_service import bound_stand_in
from agent_testing.file_service import jpeg
from agent_testing.file_service import word
from agent_testing.file_service import words
from agent_testing.look import _pdf
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from PIL import Image

from agent.common import image_view_budget
from agent.common.focus_file import set_turn_intent
from agent.common.focus_region import FocusRegion
from agent.common.tool_facts import facts_of
from agent.tools.look import place_look as place
from agent.tools.look import register
from agent.tools.look.place_look import framed_jpeg
from agent.tools.look.place_look import located_jpeg
from agent.tools.look.place_look import surroundings
from agent.tools.look.register import run_place_look

stored = look.stored
room = look.room

FRAME = FocusRegion(page=1, x=0.4, y=0.4, w=0.2, h=0.1)
WIDTH, HEIGHT = 2384.0, 1684.0


def _grey(size: tuple[int, int], shade: int) -> bytes:
    held = io.BytesIO()
    Image.new("RGB", size, (shade, shade, shade)).save(held, format="JPEG", quality=95)
    return held.getvalue()


def _pixel(data: bytes, at: tuple[int, int]) -> tuple[int, int, int]:
    return Image.open(io.BytesIO(data)).convert("RGB").getpixel(at)


def _images(blocks: list[dict]) -> list[bytes]:
    return [
        base64.b64decode(block["image_url"]["url"].split(",", 1)[1]) for block in blocks if block["type"] == "image_url"
    ]


class TestWhatIsShown:
    def test_the_frame_is_shown_with_a_fifth_of_itself_around_it_or_three_percent_of_the_page(self) -> None:
        assert surroundings(FRAME) == pytest.approx((0.36, 0.37, 0.28, 0.16))

    def test_a_side_the_frame_almost_fills_is_not_grown(self) -> None:
        wide = FocusRegion(page=1, x=0.02, y=0.4, w=0.95, h=0.1)

        assert surroundings(wide) == pytest.approx((0.02, 0.37, 0.95, 0.16))

    def test_the_surroundings_stop_at_the_page_edge(self) -> None:
        at_the_edge = FocusRegion(page=1, x=0.0, y=0.9, w=0.5, h=0.1)

        assert surroundings(at_the_edge) == pytest.approx((0.0, 0.87, 0.6, 0.13))

    def test_outside_the_outline_is_dimmed_toward_white_inside_stays_and_the_outline_is_drawn(self) -> None:
        square = ((0.25, 0.25), (0.75, 0.25), (0.75, 0.75), (0.25, 0.75))

        framed = framed_jpeg(_grey((100, 100), 100), (0.0, 0.0, 1.0, 1.0), square)

        assert _pixel(framed, (5, 5))[0] == pytest.approx(177, abs=8)
        assert _pixel(framed, (50, 50))[0] == pytest.approx(100, abs=8)
        red, green, blue = _pixel(framed, (25, 50))
        assert blue > 180 and red < 90

    def test_a_free_outline_dims_what_its_bounding_box_holds_beyond_it(self) -> None:
        triangle = ((0.0, 0.0), (1.0, 0.0), (0.0, 1.0))

        framed = framed_jpeg(_grey((100, 100), 100), (0.0, 0.0, 1.0, 1.0), triangle)

        assert _pixel(framed, (90, 90))[0] == pytest.approx(177, abs=8)
        assert _pixel(framed, (20, 20))[0] == pytest.approx(100, abs=8)

    def test_the_locator_outlines_the_place_on_the_whole_page_in_the_same_blue(self) -> None:
        square = ((0.25, 0.25), (0.75, 0.25), (0.75, 0.75), (0.25, 0.75))

        red, _, blue = _pixel(located_jpeg(_grey((200, 100), 255), square), (50, 50))

        assert blue - red > 60


class TestThePlaceLook:
    async def test_the_place_arrives_framed_with_its_printed_text_and_a_locator(self, stored) -> None:
        inside = word("2,40", 0.5 * WIDTH, 0.45 * HEIGHT)
        around = word("T30", 0.37 * WIDTH, 0.45 * HEIGHT)
        bound_stand_in().hold(data=_pdf(), pictures={1: jpeg(400, 300)}, words={1: words(inside, around)})
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
        token = image_view_budget.begin_image_view_budget()
        try:
            shown = await run_place_look("Grundriss_EG.pdf", FRAME)
            budget = image_view_budget.get_image_view_budget()
            assert budget is not None and budget.regions_viewed == 1 and budget.overviews_used == 0
        finally:
            image_view_budget.end_image_view_budget(token)

        assert isinstance(shown, list)
        text = shown[0]["text"]
        assert text.startswith("The place the person selected on page 1 of 'Grundriss_EG.pdf'")
        assert "[x=0.360, y=0.370, w=0.280, h=0.160]" in text
        assert "2,40" in text and "T30" not in text
        assert len(_images(shown)) == 2
        assert any("outlined in the same blue" in block.get("text", "") for block in shown)

    async def test_a_page_that_cannot_be_shown_says_why_and_nothing_more(self, stored) -> None:
        bound_stand_in().hold(data=_pdf(), pictures={}, words={1: words()})
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        shown = await run_place_look("Grundriss_EG.pdf", FRAME)

        assert isinstance(shown, str) and "has no page 1 to show" in shown


class TestTheOpening:
    async def test_no_place_or_no_look_shows_nothing(self) -> None:
        class Turn:
            focus_region = None

        assert await place.place_look(Turn(), ("call_operation",)) == []
        Turn.focus_region = FRAME
        assert await place.place_look(Turn(), ("read_file",)) == []

    async def test_a_place_is_a_look_already_answered_after_the_question(self, monkeypatch) -> None:
        asked: list[tuple[str, FocusRegion]] = []

        async def shown(document, frame, **_):
            asked.append((document, frame))
            return [{"type": "text", "text": "the place"}]

        class Turn:
            focus_region = FRAME
            focus_file_name = "Grundriss_EG.pdf"

        monkeypatch.setattr(register, "run_place_look", shown)

        call, result = await place.place_look(Turn(), ("call_operation", "read_file"))

        assert asked == [("Grundriss_EG.pdf", FRAME)]
        assert isinstance(call, AIMessage) and isinstance(result, ToolMessage)
        [made] = call.tool_calls
        assert made["name"] == "call_operation"
        assert made["args"] == {
            "name": "document-look",
            "input": {"document": "Grundriss_EG.pdf", "page": 1, "region": [0.4, 0.4, 0.2, 0.1]},
        }
        assert result.tool_call_id == made["id"] and result.name == "call_operation"
        assert result.content == [{"type": "text", "text": "the place"}]

    async def test_a_place_that_fails_to_show_leaves_the_look_to_the_model(self, monkeypatch) -> None:
        async def broken(document, frame, **_):
            raise OSError("cannot identify image file")

        class Turn:
            focus_region = FRAME
            focus_file_name = None

        monkeypatch.setattr(register, "run_place_look", broken)

        call, result = await place.place_look(Turn(), ("call_operation",))

        assert call.tool_calls[0]["args"]["input"]["document"] == ""
        assert result.content == place.UNSHOWN

    async def test_the_place_is_shown_as_the_turns_model_sees_images(self, monkeypatch) -> None:
        from agent.common.model_vision import current_chat_model

        async def shown(document, frame, **_):
            return current_chat_model()

        class Turn:
            focus_region = FRAME
            focus_file_name = "Grundriss_EG.pdf"

        monkeypatch.setattr(register, "run_place_look", shown)

        _, result = await place.place_look(Turn(), ("call_operation",), "vendor/text-only")

        assert result.content == "vendor/text-only"

    async def test_a_place_on_a_restricted_shelf_is_admitted_like_the_models_own_look(self, monkeypatch) -> None:
        from agent.knowledge import restricted_use

        shelf = "proj_holzbau_r0123456789ab"
        carried: list[list[str]] = []

        async def shown(document, frame, **_):
            restricted_use.note_collections_read([shelf])
            return "the place"

        async def refused(messages):
            carried.extend(facts_of(message).collections for message in messages)
            return [message.model_copy(update={"content": restricted_use.WITHHELD_NOTICE}) for message in messages]

        class Turn:
            focus_region = FRAME
            focus_file_name = "Grundriss_EG.pdf"

        monkeypatch.setattr(register, "run_place_look", shown)
        monkeypatch.setattr(restricted_use, "admit_tool_results", refused)

        call, result = await place.place_look(Turn(), ("call_operation",))

        assert carried == [[shelf]]
        assert isinstance(call, AIMessage) and result.content == restricted_use.WITHHELD_NOTICE

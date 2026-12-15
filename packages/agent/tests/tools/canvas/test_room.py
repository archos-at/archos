from __future__ import annotations

import pytest
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import OK_BODY
from agent_testing.canvas import OTHER_DOCUMENT
from agent_testing.canvas import ROOM_BODY
from agent_testing.canvas import answering

from agent.tools.canvas import presence
from agent.tools.canvas.register import run_highlight
from agent.tools.canvas.register import run_point
from agent.tools.canvas.register import run_room


class TestTheRoom:
    async def test_it_says_who_is_where_in_words_a_model_resolves_here_against(self, monkeypatch, calls):
        answering(monkeypatch, calls, ROOM_BODY)

        result = await run_room()

        assert calls[0][0]["op"] == "room"
        for expected in (
            "Anna Berger (Person): is viewing p. 2, about 35 % down",
            "has selected annotation no. 4",
            "is drawing a frame: p. 2, x 0.30–0.40, y 0.50–0.60",
            "- Martin Huber (Person)\n",
            "5 open, 2 proposals",
        ):
            assert expected in result, expected

    async def test_an_agent_peer_is_the_agent_under_its_new_kind(self, monkeypatch, calls):
        peer = {"name": "Martin Huber", "kind": "agent", "page": None, "viewport": None, "selectedMarkNumber": None}
        answering(monkeypatch, calls, {**ROOM_BODY, "peers": [peer]})

        result = await run_room()

        assert "- Martin Huber (Agent)" in result

    async def test_an_empty_room_says_so(self, monkeypatch, calls):
        answering(monkeypatch, calls, {**ROOM_BODY, "peers": []})

        assert "Nobody has it open right now" in await run_room()

    async def test_the_room_op_names_the_answer_this_turn_writes(self, monkeypatch, calls):
        answering(monkeypatch, calls, ROOM_BODY)

        await run_room()

        assert "answerMessageId" in calls[0][0]


class TestPointingAndHighlighting:
    async def test_a_point_moves_the_cursor_and_the_turn_remembers_to_leave(self, monkeypatch, calls):
        answering(monkeypatch, calls, OK_BODY)

        result = await run_point(2, 0.4, 0.5, "Hier")

        sent = {key: value for key, value in calls[0][0].items() if key != "answerMessageId"}
        assert sent == {"op": "point", "page": 2, "x": 0.4, "y": 0.5, "label": "Hier", "documentId": DOCUMENT}
        assert "p. 2" in result
        assert presence.current_canvas_presence().documents == {DOCUMENT}

    async def test_a_highlight_carries_its_label_and_is_clamped_onto_the_page(self, monkeypatch, calls):
        answering(monkeypatch, calls, OK_BODY)

        await run_highlight(1, 0.9, 0.2, 0.11, 0.1, "Hier: Fluchtweg 1,10 m")

        sent = {key: value for key, value in calls[0][0].items() if key != "answerMessageId"}
        assert sent == {
            "op": "highlight",
            "page": 1,
            "x": 0.9,
            "y": 0.2,
            "w": 0.1,
            "h": 0.1,
            "label": "Hier: Fluchtweg 1,10 m",
            "documentId": DOCUMENT,
        }

    @pytest.mark.parametrize(
        ("arguments", "expected"),
        [
            ((0, 0.1, 0.1, 0.1, 0.1, "x"), "from 1"),
            ((1, 120, 0.1, 0.1, 0.1, "x"), "not pixels"),
            ((1, 0.1, 0.1, 0.0, 0.1, "x"), "greater than 0"),
            ((1, 0.8, 0.1, 0.5, 0.1, "x"), "beyond the page"),
            ((1, 0.1, 0.1, 0.1, 0.1, "  "), "`label`"),
            ((1, 0.1, 0.1, 0.1, 0.1, "x" * 121), "at most 120"),
        ],
    )
    async def test_a_bad_highlight_is_refused_before_anything_is_sent(self, monkeypatch, calls, arguments, expected):
        answering(monkeypatch, calls, OK_BODY)

        result = await run_highlight(*arguments)

        assert calls == [] and expected in result

    async def test_the_turn_leaves_every_document_it_appeared_on(self, monkeypatch, calls, lookups):
        answering(monkeypatch, calls, OK_BODY)

        await run_point(1, 0.5, 0.5)
        await run_highlight(1, 0.1, 0.1, 0.2, 0.2, "Hier", document="Grundriss_OG.pdf")
        await presence.leave_canvas(presence.current_canvas_presence())

        leaves = [payload for payload, _ in calls if payload["op"] == "leave"]
        assert {"op": "leave", "documentId": DOCUMENT} in leaves, leaves
        assert {"op": "leave", "documentId": OTHER_DOCUMENT} in leaves, leaves
        assert presence.current_canvas_presence().documents == set()

    async def test_a_turn_that_never_pointed_sends_no_leave(self, monkeypatch, calls):
        answering(monkeypatch, calls, OK_BODY)

        await presence.leave_canvas(presence.current_canvas_presence())

        assert calls == []

    async def test_leaving_never_raises(self, monkeypatch, calls):
        def broken(*_args, **_kwargs):
            raise RuntimeError("socket gone")

        monkeypatch.setattr(presence, "post_canvas", broken)
        presence.note_presence(DOCUMENT)

        await presence.leave_canvas(presence.current_canvas_presence())


class TestOneToolForTheRoom:
    async def test_a_place_moves_the_pointer(self, monkeypatch, calls):
        answering(monkeypatch, calls, OK_BODY)

        result = await run_room(page=2, x=0.4, y=0.5, label="Hier")

        assert calls[0][0]["op"] == "point" and calls[0][0]["label"] == "Hier"
        assert "Your pointer is on p. 2" in result

    async def test_a_place_with_a_size_shows_a_frame(self, monkeypatch, calls):
        answering(monkeypatch, calls, OK_BODY)

        result = await run_room(page=1, x=0.1, y=0.1, w=0.2, h=0.2, label="Hier: Fluchtweg")

        assert calls[0][0]["op"] == "highlight"
        assert "„Hier: Fluchtweg“ on p. 1" in result

    @pytest.mark.parametrize(
        ("arguments", "expected"),
        [
            ({"page": 1, "x": 0.1}, "`page`, `x` and `y`"),
            ({"x": 0.1, "y": 0.1}, "`page`, `x` and `y`"),
            ({"page": 1, "x": 0.1, "y": 0.1, "w": 0.2}, "both `w` and `h`"),
            ({"page": 1, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}, "`label`"),
        ],
    )
    async def test_a_half_given_place_is_refused_before_anything_is_sent(self, monkeypatch, calls, arguments, expected):
        answering(monkeypatch, calls, OK_BODY)

        result = await run_room(**arguments)

        assert calls == [] and expected in result

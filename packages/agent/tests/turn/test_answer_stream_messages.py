from __future__ import annotations

import re
import threading

from langchain_core.messages import AIMessage
from langchain_core.messages import AIMessageChunk
from langchain_core.messages import ToolMessage

from agent.common.wire_v2 import AnswerRetractedBody
from agent.common.wire_v2 import CardBody
from agent.common.wire_v2 import CardRefusedBody
from agent.common.wire_v2 import EmptyValue
from agent.common.wire_v2 import MastheadBody
from agent.common.wire_v2 import StateSnapshotBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.common.wire_v2 import TextMessageEndBody
from agent.common.wire_v2 import TextMessageStartBody
from agent.core.answer_pipeline import SettledStream
from agent.turn import answer_stream
from agent.turn.answer_stream import MessagesAnswerRelay
from agent.turn.answer_stream import bound_live_prose

MODEL = {"langgraph_node": "model"}
ANSWER = "In GK 4 gilt ein Fluchtweg von höchstens 40 m [1].\n\n**Quellen:**\n- [1] oib-rl_2.pdf, p.12"


def _text(bodies) -> str:
    return "".join(body.delta for body in bodies if isinstance(body, TextMessageContentBody))


def _of(bodies, kind):
    return [body for body in bodies if isinstance(body, kind)]


def _settled(content: str, sources=()) -> SettledStream:
    return SettledStream(content=content, sources=list(sources))


class _Live:
    def __init__(self, settled=None, masthead=None, card=lambda payload: payload, raises=False, tool_cards=()):
        self.settled, self._masthead, self._card, self.raises = settled, masthead, card, raises
        self._tool_cards = list(tool_cards)
        self.asked: list[tuple] = []
        self.threads: list[int] = []

    def tool_cards(self):
        return list(self._tool_cards)

    def place(self, text):
        offset = len(self._tool_cards)
        return re.sub(r"\[\[card:(\d+)\]\]", lambda m: f"[[card:{int(m.group(1)) + offset}]]", text)

    def masthead(self, fields, prose=""):
        self.asked.append(("masthead", fields))
        return self._masthead

    def settle(self, prose, sources_text, fields):
        self.threads.append(threading.get_ident())
        self.asked.append(("settle", prose, sources_text, fields))
        if self.raises:
            raise ValueError("registry gone")
        return self.settled

    def card(self, payload):
        return self._card(payload)


def _chunks(text: str, call: str, size: int = 7, *, tool_call: dict | None = None) -> list[AIMessageChunk]:
    chunks = [AIMessageChunk(content=text[i : i + size], id=call) for i in range(0, len(text), size)]
    if tool_call is not None:
        chunks.append(AIMessageChunk(content="", id=call, tool_call_chunks=[tool_call]))
    chunks.append(AIMessageChunk(content="", id=call, chunk_position="last"))
    return chunks


async def _relay(messages, live=None, *, metadata=MODEL, relay=None):
    relay = relay or MessagesAnswerRelay("m1", (lambda handed: live) if live is not None else None)
    bodies = []
    for message in messages:
        bodies += await relay.feed(message, metadata)
    bodies += await relay.close()
    return bodies


async def test_the_answer_streams_its_prose_between_one_start_and_one_end():
    bodies = await _relay(_chunks(ANSWER, "run-1"))
    assert _text(bodies).rstrip() == "In GK 4 gilt ein Fluchtweg von höchstens 40 m [1]."
    assert bodies[0] == TextMessageStartBody(message_id="m1")
    assert bodies[-1] == TextMessageEndBody(message_id="m1")


async def test_the_summary_of_a_long_conversation_is_not_streamed_as_the_answer():
    relay = MessagesAnswerRelay("m1")
    for chunk in _chunks("## SESSION INTENT intern", "summary"):
        assert await relay.feed(chunk, {**MODEL, "lc_source": "summarization"}) == []
    bodies = await _relay(_chunks("Antwort.", "run-1"), relay=relay)
    assert _of(bodies, AnswerRetractedBody) == [] and _text(bodies).rstrip() == "Antwort."


async def test_the_closed_answer_is_settled_into_one_snapshot_off_the_event_loop():
    live = _Live(settled=_settled("In GK 4 … 40 m [1].", [{"content": "[OIB] a.pdf", "number": 1}]))
    bodies = await _relay(_chunks(ANSWER, "run-1"), live)

    (snapshot,) = _of(bodies, StateSnapshotBody)
    assert snapshot.snapshot.sources[0].number == 1
    assert bodies[-2:] == [TextMessageEndBody(message_id="m1"), snapshot]
    _, prose, sources_text, _fields = live.asked[-1]
    assert prose.rstrip().endswith("40 m [1].") and sources_text.startswith("**Quellen:**")
    assert live.threads and live.threads[0] != threading.get_ident()


async def test_a_settle_that_raises_leaves_the_markers_pending():
    bodies = await _relay(_chunks(ANSWER, "run-1"), _Live(raises=True))
    assert _of(bodies, StateSnapshotBody) == [] and _text(bodies)


async def test_the_masthead_goes_out_before_the_first_word_and_the_cards_after_the_settle():
    reply = (
        "topic: Fluchtweg\n\n"
        "In GK 4 gilt ein Fluchtweg von höchstens 40 m [1].\n\n"
        '```card\n{"type": "table"}\n```\n\n```card\n{"type": "broken"}\n```\n\n```card\n{"type": "surface"\n```\n\n'
        "**Quellen:**\n- [1] a.pdf, p.1"
    )
    live = _Live(
        settled=_settled("…"),
        masthead={"v": 1, "topic": "Fluchtweg"},
        card=lambda payload: None if payload["type"] == "broken" else payload,
    )
    bodies = await _relay(_chunks(reply, "run-1", size=3), live)

    assert isinstance(bodies[0], MastheadBody) and bodies[0].value.answer_meta["topic"] == "Fluchtweg"
    assert live.asked[0] == ("masthead", {"topic": "Fluchtweg"})
    kinds = [type(body) for body in bodies]
    assert kinds.index(StateSnapshotBody) < kinds.index(CardBody)
    assert [(b.value.index, b.value.card["type"]) for b in _of(bodies, CardBody)] == [(0, "table")]
    assert [b.value.index for b in _of(bodies, CardRefusedBody)] == [1, 2]  # refused by the gate, unparseable
    assert "[[card:1]]" in _text(bodies) and "[[card:3]]" in _text(bodies) and "```" not in _text(bodies)


async def test_a_tools_card_heads_the_live_list_and_the_placeholders_follow_it():
    draft = {"type": "document_draft", "path": "a.md"}
    reply = (
        'Der Entwurf liegt vor.\n\n```card\n{"type": "table"}\n```\n\nSiehe oben [1].\n\n**Quellen:**\n- [1] a.pdf, p.1'
    )
    live = _Live(settled=_settled("Der Entwurf liegt vor.\n\n[[card:1]]\n\nSiehe oben [1]."), tool_cards=[draft])
    bodies = await _relay(_chunks(reply, "run-1"), live)

    assert "[[card:2]]" in _text(bodies) and "[[card:1]]" not in _text(bodies)
    (snapshot,) = _of(bodies, StateSnapshotBody)
    assert "[[card:2]]" in snapshot.snapshot.text
    assert [(b.value.index, b.value.card) for b in _of(bodies, CardBody)] == [(0, draft), (1, {"type": "table"})]


async def test_a_handed_out_card_marker_keeps_its_number_and_the_fence_counts_on_after_it():
    handed: list[frozenset[int]] = []
    live = _Live(settled=_settled("…"))

    def live_for_call(numbers):
        handed.append(numbers)
        return live

    relay = MessagesAnswerRelay("m1", live_for_call)
    tool = ToolMessage(content="Entwurf angelegt. Zeige ihn mit [[card:1]].", tool_call_id="c1")
    reply = 'Hier [[card:1]].\n\n```card\n{"type": "table"}\n```\n'
    bodies = await _relay([tool, *_chunks(reply, "run-2")], relay=relay)

    assert handed == [frozenset({1})]
    assert _text(bodies) == "Hier [[card:1]].\n\n[[card:2]]\n"


async def test_a_call_that_also_asks_for_tools_takes_back_what_it_showed_and_the_answer_streams_after():
    call = {"name": "knowledge_search", "args": '{"query": "GK 4"}', "id": "c1", "index": 0}
    live = _Live(settled=_settled("Die Antwort [1]."))
    preamble = "Ich suche zuerst in der OIB-Richtlinie 2 nach der Fluchtweglänge.\n"
    bodies = await _relay(
        [*_chunks(preamble, "run-1", tool_call=call), ToolMessage("…", tool_call_id="c1"), *_chunks(ANSWER, "run-2")],
        live,
    )

    retracted = bodies.index(AnswerRetractedBody(value=EmptyValue()))
    assert _text(bodies[:retracted]).startswith("Ich suche")
    assert _text(bodies[retracted:]).startswith("In GK 4")
    assert len(_of(bodies, StateSnapshotBody)) == 1
    assert [a[0] for a in live.asked] == ["settle"]  # the round was never settled


async def test_a_tool_round_that_showed_nothing_retracts_nothing():
    call = {"name": "knowledge_search", "args": "{}", "id": "c1", "index": 0}
    bodies = await _relay(_chunks("Kurz", "run-1", tool_call=call), _Live())
    assert bodies == []


async def test_a_call_after_the_finished_answer_retracts_it_and_only_the_last_answer_settles():
    live = _Live(settled=_settled("B [1]."))
    steered = "Die zweite Fassung nach dem Hinweis, mit 40 m [1].\n\n**Quellen:**\n- [1] a.pdf, p.1"
    bodies = await _relay([*_chunks(ANSWER, "run-1"), *_chunks(steered, "run-2")], live)

    kinds = [type(body) for body in bodies]
    assert kinds.count(AnswerRetractedBody) == 1 and kinds.count(StateSnapshotBody) == 1
    retracted = kinds.index(AnswerRetractedBody)
    assert _text(bodies[:retracted]).startswith("In GK 4") and _text(bodies[retracted:]).startswith("Die zweite")
    (settle,) = [asked for asked in live.asked if asked[0] == "settle"]
    assert settle[1].startswith("Die zweite")


async def test_a_header_steered_away_takes_its_masthead_back_too():
    live = _Live(settled=_settled("x"), masthead={"topic": "A"})
    first = "topic: A\n\nErste Fassung, die der Hinweis überholt."
    bodies = await _relay([*_chunks(first, "run-1"), *_chunks(ANSWER, "run-2")], live)
    kinds = [type(body) for body in bodies]
    assert kinds.index(MastheadBody) < kinds.index(AnswerRetractedBody)


async def test_only_the_agents_model_node_streams():
    summarizer = {"langgraph_node": "SummarizationMiddleware.before_model"}
    relay = MessagesAnswerRelay("m1")
    assert await _relay(_chunks(ANSWER, "run-0"), metadata=summarizer, relay=relay) == []
    tool = {"langgraph_node": "tools"}
    assert await relay.feed(AIMessageChunk(content="Rerank-Text, der nie zu sehen ist.", id="x"), tool) == []


async def test_a_message_the_graph_repeats_after_its_chunks_is_not_streamed_twice():
    relay = MessagesAnswerRelay("m1")
    bodies = await _relay([*_chunks(ANSWER, "run-1"), AIMessage(content=ANSWER, id="run-1")], relay=relay)
    assert _text(bodies).count("In GK 4") == 1


async def test_an_unstreamed_reply_is_relayed_whole():
    bodies = await _relay([AIMessage(content=ANSWER, id="run-1")], _Live(settled=_settled("x")))
    assert _text(bodies).startswith("In GK 4") and len(_of(bodies, StateSnapshotBody)) == 1


async def test_deltas_are_coalesced_at_the_producer_and_flushed_before_any_other_body(monkeypatch):
    monkeypatch.setattr(answer_stream.time, "monotonic", lambda: 0.0)
    answer = "Ein Satz [1] und noch einer. Und ein zweiter Satz folgt hier."
    bodies = await _relay(_chunks(answer, "run-1", size=4))

    deltas = [body.delta for body in _of(bodies, TextMessageContentBody)]
    assert len(deltas) == 2, "the first delta at once, the rest in one body at the end, never one per token"
    assert "".join(deltas) == answer
    assert isinstance(bodies[-2], TextMessageContentBody) and isinstance(bodies[-1], TextMessageEndBody)


async def test_a_responses_api_chunk_streams_its_text_blocks_and_never_its_reasoning():
    chunk = AIMessageChunk(
        content=[{"type": "reasoning", "summary": [{"text": "denke"}]}, {"type": "text", "text": ANSWER}], id="r"
    )
    bodies = await _relay([chunk, AIMessageChunk(content=[], id="r", chunk_position="last")])
    assert "denke" not in _text(bodies) and _text(bodies).startswith("In GK 4")


def test_the_relay_is_there_only_when_the_turn_streams():
    assert MessagesAnswerRelay.for_turn() is None
    with bound_live_prose("m7"):
        relay = MessagesAnswerRelay.for_turn()
    assert relay is not None and relay._message_id == "m7"


PROPOSAL = {"type": "operation_proposal", "title": "Wände versetzen", "proposal_id": "p-1"}


def _proposing_relay(cards: list[dict]) -> MessagesAnswerRelay:
    live = _Live(settled=_settled("Fertig."), tool_cards=cards)
    return MessagesAnswerRelay("m1", lambda handed: live, tool_cards=lambda: list(cards))


async def test_a_proposal_goes_out_when_it_exists_and_not_again_at_the_end():
    cards: list[dict] = []
    relay = _proposing_relay(cards)
    assert relay.new_proposals() == []

    cards.append(PROPOSAL)
    shown = relay.new_proposals()

    assert [(body.value.index, body.value.card) for body in shown] == [(0, PROPOSAL)]
    assert relay.new_proposals() == []
    assert _of(await _relay(_chunks("Fertig.", "run-1"), relay=relay), CardBody) == []


async def test_a_card_that_waits_for_nobody_keeps_its_turn_at_the_end_and_a_proposal_its_place_in_the_list():
    draft = {"type": "document_draft", "path": "a.md"}
    relay = _proposing_relay([draft, PROPOSAL])

    assert [body.value.index for body in relay.new_proposals()] == [1]
    closing = _of(await _relay(_chunks("Fertig.", "run-1"), relay=relay), CardBody)
    assert [(body.value.index, body.value.card) for body in closing] == [(0, draft)]

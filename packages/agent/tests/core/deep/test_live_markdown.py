from __future__ import annotations

import json
import logging

from agent_testing.settle_streamed import SOURCES
from agent_testing.settle_streamed import _registry
from langchain_core.messages import AIMessageChunk

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common.answer_markdown_stream import read_answer
from agent.common.wire_v2 import CardBody
from agent.common.wire_v2 import StateSnapshotBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.core.answer_pipeline import settle_streamed_citations
from agent.core.live_answer import LiveAnswer
from agent.turn.answer_stream import MessagesAnswerRelay
from agent.turn.streaming import TurnTextFold
from agent.turn.streaming import note_settled_replaced

MODEL = {"langgraph_node": "model"}


async def _relayed(text: str, registry) -> list:
    relay = MessagesAnswerRelay("m1", lambda handed: LiveAnswer(registry, handed=handed))
    bodies = []
    for start in range(0, len(text), 5):
        bodies += await relay.feed(AIMessageChunk(content=text[start : start + 5], id="run-1"), MODEL)
    bodies += await relay.feed(AIMessageChunk(content="", id="run-1", chunk_position="last"), MODEL)
    return bodies + await relay.close()


def test_the_streamed_markdown_settles_with_the_numbers_the_terminal_will_give():
    answer = read_answer("topic: Fluchtweg\n\nFluchtweg 40 m [1], erfunden [2], Treppe [3].\n\n" + SOURCES)

    settled = settle_streamed_citations(answer.prose, answer.sources_text, _registry())

    body, _, section = settled.content.partition("\n\n")
    assert body == "Fluchtweg 40 m [1], erfunden, Treppe [2]."
    assert "erfunden.pdf" not in section and "[3]" not in section
    assert [s["number"] for s in settled.sources] == [1, 2]


async def test_the_live_positions_are_the_terminals():
    from agent.common.answer_envelope import AnswerMeta
    from agent.core.envelope_cards import _register_envelope_cards

    text = (
        "Die Tabelle:\n\n"
        '```card\n{"type": "ifc_model_picker", "title": "Haus A", "note": "GK 4."}\n```\n\n'
        "Die Karte:\n\n"
        '```card\n{"type": "ifc_model_picker", "title": "Haus B", "note": "Fluchtweg."}\n```'
    )
    answer = read_answer(text)
    cards, token = CardRegistry(), None
    cards.add({"type": "document_draft", "path": "a.md"})
    token = set_card_registry(cards)
    try:
        bodies = await _relayed(text, _registry())
        streamed = [body.value.card for body in bodies if isinstance(body, CardBody)]
        terminal = await _register_envelope_cards(AnswerMeta(cards=list(answer.cards)), answer.prose, [], None)
    finally:
        reset_card_registry(token)
    assert "".join(b.delta for b in bodies if isinstance(b, TextMessageContentBody)) == terminal
    assert streamed == cards.snapshot()


async def test_a_card_after_the_settle_carries_the_settled_numbers():
    surface = {
        "type": "surface",
        "title": "Tragende Wände",
        "components": [
            {
                "id": "root",
                "component": "Tabs",
                "tabs": [{"title": "GK 4", "child": "a"}, {"title": "W", "child": "t"}],
            },
            {"id": "a", "component": "ifc_model_picker", "title": "Haus A", "note": "GK 4."},
            {"id": "t", "component": "Text", "text": "Die Wand REI 60 [2]."},
        ],
    }
    text = (
        "Erfunden [1], die Wand REI 60 [2].\n\n"
        f"```card\n{json.dumps(surface, ensure_ascii=False)}\n```\n\n"
        "**Quellen:**\n- [1] erfunden.pdf, p.1\n- [2] oib-rl_2_ausgabe_mai_2023.pdf, p.12"
    )
    bodies = await _relayed(text, _registry())
    (card,) = [body.value.card for body in bodies if isinstance(body, CardBody)]
    assert [c["text"] for c in card["components"] if c["component"] == "Text"] == ["Die Wand REI 60 [1]."]


async def test_a_terminal_that_repeats_the_settled_answer_is_not_counted_and_one_that_differs_is(caplog):
    bodies = await _relayed("Fluchtweg 40 m [1], erfunden [2].\n\n" + SOURCES, _registry())
    fold = TurnTextFold()
    for body in bodies:
        fold.add(body)
    (snapshot,) = [body for body in bodies if isinstance(body, StateSnapshotBody)]
    assert fold.settled == snapshot.snapshot.text
    with caplog.at_level(logging.INFO):
        assert note_settled_replaced(fold.settled, snapshot.snapshot.text + "\n") is False
        assert note_settled_replaced(fold.settled, "Fluchtweg 40 m [1] [nicht wörtlich].") is True
    assert "terminal frame replaced the settled answer" in caplog.text

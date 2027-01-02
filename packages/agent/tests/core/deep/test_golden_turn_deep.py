from __future__ import annotations

import json
import os
from pathlib import Path

from deepagents import create_deep_agent
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessageChunk
from langchain_core.outputs import ChatGenerationChunk
from langchain_core.tools import tool

from agent.cards.registry import CardRegistry
from agent.cards.registry import get_card_registry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.common.wire_turn_control import ShownAnswer
from agent.common.wire_v2 import WIRE_EVENT
from agent.common.wire_v2 import RunStartedBody
from agent.common.wire_v2 import stamp
from agent.common.wire_v2 import to_frame
from agent.core.live_answer import LiveAnswer
from agent.turn import answer_stream
from agent.turn.answer_stream import MessagesAnswerRelay
from agent.turn.streaming import TurnTextFold

GOLDEN = Path(__file__).resolve().parents[5] / "tests" / "fixtures" / "wire_v2" / "golden_turn_deep.jsonl"
CONVERSATION_ID = "5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11"
TURN_ID = "msg_1759000000000_3"
MESSAGE_ID = "55c57d84-20b3-5e6e-b8cc-1a97bde17db1"

DRAFT = {"type": "document_draft", "path": "fluchtweg.md"}
PREAMBLE = "Ich suche zuerst in der OIB-Richtlinie 2 nach der Gehweglänge.\n"
ANSWER = (
    "topic: Fluchtweglänge\n"
    "\n"
    "Für **Gebäudeklasse 4** darf die Gehweglänge zu einem Treppenhaus höchstens **40 m** betragen [1]. "
    "Eine Ausnahme [2] gibt es nicht.\n"
    "\n"
    '```card\n{"type": "ifc_model_picker", "title": "Haus A", "note": "GK 4."}\n```\n'
    "\n"
    "Den Entwurf finden Sie hier: [[card:1]]\n"
    "\n"
    '```card\n{"type": "ifc_model_picker", "title": \n```\n'
    "\n"
    "**Quellen:**\n"
    "- [1] oib-rl_2_ausgabe_mai_2023.pdf, p.12\n"
    "- [2] erfunden.pdf, p.1\n"
)
REPLIES = [
    (PREAMBLE, [{"name": "draft_document", "args": {"path": "fluchtweg.md"}, "id": "call_1"}]),
    (ANSWER, []),
]


class ScriptedModel(BaseChatModel):
    replies: list = []
    size: int = 9
    calls: int = 0

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        raise NotImplementedError("the deep turn streams")

    async def _astream(self, messages, stop=None, run_manager=None, **kwargs):
        text, calls = self.replies[self.calls]
        self.calls += 1
        for start in range(0, len(text), self.size):
            yield ChatGenerationChunk(message=AIMessageChunk(content=text[start : start + self.size]))
        for index, call in enumerate(calls):
            chunk = {"name": call["name"], "args": json.dumps(call["args"]), "id": call["id"], "index": index}
            yield ChatGenerationChunk(message=AIMessageChunk(content="", tool_call_chunks=[chunk]))


@tool(description="File a draft document.")
def draft_document(path: str) -> str:
    get_card_registry().add(dict(DRAFT))
    return "Entwurf angelegt. Zeige ihn mit [[card:1]]."


def _registry() -> SourceRegistry:
    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            citation_key="oib-rl_2_ausgabe_mai_2023.pdf, p.12",
            source_type="knowledge_layer",
            collection="base_corpus",
            tool_name="knowledge_search",
        )
    )
    return registry


async def deep_turn_bodies(replies=REPLIES, *, size: int = 9) -> list:
    graph = create_deep_agent(model=ScriptedModel(replies=replies, size=size), tools=[draft_document])
    registry = _registry()
    relay = MessagesAnswerRelay(MESSAGE_ID, lambda handed: LiveAnswer(registry, handed=handed))
    token = set_card_registry(CardRegistry())
    bodies: list = []
    try:
        stream = graph.astream(
            {"messages": [{"role": "user", "content": "Wie lang darf der Fluchtweg in GK 4 sein?"}]},
            stream_mode=["messages"],
            subgraphs=True,
        )
        async for namespace, _mode, (message, metadata) in stream:
            if not namespace:
                bodies += await relay.feed(message, metadata)
        bodies += await relay.close()
    finally:
        reset_card_registry(token)
    return bodies


def _frames(bodies) -> list[dict]:
    stamped = [RunStartedBody(message_id=MESSAGE_ID), *bodies]
    return [
        to_frame(stamp(body, conversation_id=CONVERSATION_ID, turn_id=TURN_ID, seq=seq, ts=0))
        for seq, body in enumerate(stamped, start=1)
    ]


async def test_the_deep_turn_is_the_golden_frame_for_frame(monkeypatch):
    monkeypatch.setattr(answer_stream.time, "monotonic", lambda: 0.0)
    frames = _frames(await deep_turn_bodies())
    lines = [json.dumps({k: v for k, v in frame.items() if k != "ts"}, ensure_ascii=False) for frame in frames]
    if os.environ.get("REGEN_GOLDEN"):
        GOLDEN.write_text("\n".join(lines) + "\n", encoding="utf-8")
    assert lines == GOLDEN.read_text(encoding="utf-8").splitlines()


async def test_the_deep_frames_are_valid_and_in_the_reading_order():
    frames = _frames(await deep_turn_bodies(size=4))
    for frame in frames:
        assert to_frame(WIRE_EVENT.validate_python(frame)) == frame
        assert len(json.dumps(frame).encode()) < 4096
    names = [frame["name"] if frame["type"] == "CUSTOM" else frame["type"] for frame in frames]
    retracted = names.index("answer_retracted")
    answer = names[retracted + 1 :]
    assert answer.index("masthead") < answer.index("TEXT_MESSAGE_START") < answer.index("TEXT_MESSAGE_CONTENT")
    assert names.count("STATE_SNAPSHOT") == 1
    assert answer.index("STATE_SNAPSHOT") < answer.index("card")
    assert answer[answer.index("STATE_SNAPSHOT") + 1 :] == ["card", "card", "card_refused"]


async def test_the_reader_is_left_with_the_settled_answer_and_its_cards():
    fold = TurnTextFold()
    bodies = await deep_turn_bodies()
    for seq, body in enumerate(bodies, start=1):
        fold.add(body, seq)
    assert fold.settled is not None and fold.text == fold.settled
    assert "Eine Ausnahme gibt es nicht." in fold.settled  # the unbacked [2] went at the settle
    assert "[[card:2]]" in fold.settled and "[[card:1]]" in fold.settled and "[[card:3]]" in fold.settled
    kept = fold.stopped(ShownAnswer(seq=len(bodies), chars=len(fold.settled)))
    assert kept.answer_meta is not None and kept.answer_meta.get("topic") == "Fluchtweglänge"
    assert [card.card["type"] for card in kept.cards] == ["document_draft", "ifc_model_picker"]
    assert "Ich suche zuerst" not in fold.text

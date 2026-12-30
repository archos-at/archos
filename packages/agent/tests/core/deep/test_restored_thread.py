from __future__ import annotations

import pytest
from agent_testing.deep_chat import Harness
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_chat
from langchain_core.messages import AIMessage

from agent.common.bff_http import BffUnreachableError
from agent.core.deep.harness import DeepChatHarness
from agent.core.deep.restore_thread import OLDER_NOTE
from agent.core.deep.restore_thread import RESTORED_NOTE
from agent.turn.earlier_messages import EarlierMessage
from agent.turn.earlier_messages import EarlierMessages

QUESTION = EarlierMessage(role="user", text="Fluchtweg in GK 4?", author="Anna")
ANSWER = EarlierMessage(role="assistant", text="In GK 4 höchstens 40 m.")


class _Stored:
    def __init__(self, *messages: EarlierMessage, more: bool = False) -> None:
        self.earlier = EarlierMessages(messages, more)
        self.asked: list[str] = []

    async def __call__(self, conversation_id: str) -> EarlierMessages:
        self.asked.append(conversation_id)
        return self.earlier


def _harness(load, *answers: str) -> Harness:
    model = ScriptedChatModel(script=[AIMessage(content=answer) for answer in answers])
    return Harness("deep", DeepChatHarness(deep_chat(model), load_earlier=load), model)


def _spoken(request) -> list[tuple[str, str]]:
    return [(m.type, m.content) for m in request[1:] if not m.additional_kwargs]


async def test_a_conversation_whose_thread_is_gone_goes_on_from_its_stored_messages():
    stored = _Stored(QUESTION, ANSWER)
    deep = _harness(stored, "Auch in GK 5 höchstens 40 m.", "Ja.")

    await deep.turn("Und in GK 5?", thread_id="conv-back")
    await deep.turn("Sicher?", thread_id="conv-back")

    assert _spoken(deep.model.requests[0]) == [
        ("human", RESTORED_NOTE),
        ("human", "Fluchtweg in GK 4?"),
        ("ai", "In GK 4 höchstens 40 m."),
        ("human", "Und in GK 5?"),
    ]
    assert stored.asked == ["conv-back"]


async def test_a_colleagues_line_in_a_lost_thread_does_not_hide_the_stored_conversation():
    line = EarlierMessage(role="user", text="Bauherr will GK 5.", author="Bernd")
    deep = _harness(_Stored(QUESTION, ANSWER, line, more=True), "Dann gilt es auch.")
    await deep.agent.append_context_message("conv-line", "Bernd: Bauherr will GK 5.")

    await deep.turn("Was heißt das?", thread_id="conv-line")

    assert _spoken(deep.model.requests[0]) == [
        ("human", f"{RESTORED_NOTE}\n{OLDER_NOTE}"),
        ("human", "Anna: Fluchtweg in GK 4?"),
        ("ai", "In GK 4 höchstens 40 m."),
        ("human", "Bernd: Bauherr will GK 5."),
        ("human", "Was heißt das?"),
    ]


async def test_a_new_conversation_starts_without_a_note():
    deep = _harness(_Stored(), "Höchstens 40 m.")

    await deep.turn("Fluchtweg in GK 4?", thread_id="conv-new")

    assert _spoken(deep.model.requests[0]) == [("human", "Fluchtweg in GK 4?")]


async def test_stored_messages_that_cannot_be_read_fail_the_turn_instead_of_forgetting_them():
    async def unreachable(_conversation_id: str) -> EarlierMessages:
        raise BffUnreachableError("no answer")

    deep = _harness(unreachable)

    with pytest.raises(BffUnreachableError):
        await deep.turn("Und in GK 5?", thread_id="conv-down")
    assert deep.model.requests == []

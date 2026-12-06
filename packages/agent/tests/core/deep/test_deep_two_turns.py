from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.core.deep.middleware.prompt import TURN_NOTE_TAG

FIRST = "Wie lang darf der Fluchtweg in GK 4 sein?"
SECOND = "Und in GK 5?"


def _shape(message) -> tuple:
    return (message.type, message.content, tuple(c["id"] for c in getattr(message, "tool_calls", None) or ()))


async def test_turn_one_stays_in_turn_two_unchanged_and_the_prefix_is_byte_identical():
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {"query": "GK 4"}, "id": "c1"}]),
            AIMessage(content="Höchstens 40 m."),
            AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {"query": "GK 5"}, "id": "c2"}]),
            AIMessage(content="Auch höchstens 40 m."),
        ]
    )
    chat = deep_harness(model)

    first = await chat.turn(FIRST, thread_id="conv-two")
    second = await chat.turn(SECOND, thread_id="conv-two")

    assert (first.result.text, second.result.text) == ("Höchstens 40 m.", "Auch höchstens 40 m.")
    turn_one = model.requests[1] + [AIMessage(content="Höchstens 40 m.")]
    opening_of_turn_two = model.requests[2]
    assert [_shape(m) for m in opening_of_turn_two[: len(turn_one)]] == [_shape(m) for m in turn_one]
    note, question = opening_of_turn_two[len(turn_one) :][-2:]
    assert note.additional_kwargs.get(TURN_NOTE_TAG)
    assert (type(question), question.content) == (HumanMessage, SECOND)
    assert any(isinstance(m, ToolMessage) and m.tool_call_id == "c1" for m in opening_of_turn_two)

    assert len({str(request[0].content) for request in model.requests}) == 1
    assert all(payload == model.tool_payloads[0] for payload in model.tool_payloads)
    asked = [m.content for m in second.state.messages if isinstance(m, HumanMessage) and not m.additional_kwargs]
    assert asked == [FIRST, SECOND]

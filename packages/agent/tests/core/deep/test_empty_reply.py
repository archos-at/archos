from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage

from agent.common.canned_replies import NO_RESPONSE_TEXT

BROKEN = {"name": "web_search", "args": '{"query": "GK', "id": "c1", "error": None}


async def test_a_reply_with_nothing_in_it_is_asked_for_once_more() -> None:
    model = ScriptedChatModel(script=[AIMessage(content=""), AIMessage(content="Höchstens 40 m.")])
    turn = await deep_harness(model).turn("Fluchtweg in GK 4?")

    assert turn.result.text == "Höchstens 40 m."
    assert "no text and no tool call" in str(model.requests[-1][-1].content)
    assert not any(isinstance(message, AIMessage) and not message.content for message in turn.state.messages)


async def test_a_call_with_broken_arguments_is_named_to_the_model() -> None:
    model = ScriptedChatModel(
        script=[AIMessage(content="", invalid_tool_calls=[BROKEN]), AIMessage(content="Höchstens 40 m.")]
    )
    turn = await deep_harness(model).turn("Fluchtweg in GK 4?")

    assert turn.result.text == "Höchstens 40 m."
    assert "web_search with arguments that are not valid JSON" in str(model.requests[-1][-1].content)


async def test_a_model_that_stays_silent_ends_with_a_sentence_and_not_with_nothing() -> None:
    model = ScriptedChatModel(script=[AIMessage(content=""), AIMessage(content="")])
    turn = await deep_harness(model).turn("Fluchtweg in GK 4?")

    assert len(model.requests) == 2
    assert turn.result.text == NO_RESPONSE_TEXT

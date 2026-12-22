from __future__ import annotations

import asyncio

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.harness import assembled_state
from agent.core.deep.harness import thread_config
from agent.core.deep.resume import Reply
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import reset_reply
from agent.turn.response import answer_text

THREAD = "conv-shared"
LINE = "Berta: @Carl hast du die Pläne?"


def _call(name: str, call_id: str, **args: object) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": call_id}])


async def test_a_line_sent_while_a_tool_runs_never_parts_the_call_from_its_result() -> None:
    started, release = asyncio.Event(), asyncio.Event()

    @tool(description="Search the web.")
    async def web_search(query: str) -> str:
        started.set()
        await release.wait()
        return f"results: {query}"

    model = ScriptedChatModel(
        script=[
            _call("web_search", "c1", query="q"),
            AIMessage(content="Antwort eins"),
            AIMessage(content="Antwort zwei"),
        ]
    )
    harness = deep_harness(model, [web_search])
    turn = asyncio.create_task(harness.turn("Frage eins", thread_id=THREAD))
    await started.wait()
    await asyncio.sleep(0.2)
    await harness.agent.append_context_message(THREAD, LINE)
    release.set()
    await turn
    await harness.turn("Frage zwei", thread_id=THREAD)

    sent = model.requests[-1]
    called = next(i for i, message in enumerate(sent) if getattr(message, "tool_calls", None))
    assert sent[called + 1].type == "tool"
    assert LINE in [message.content for message in sent]


@pytest.mark.parametrize("options", [["Nord", "Süd"], '["Nord", "Süd"]'])
async def test_a_line_after_a_question_with_buttons_leaves_the_click_its_meaning(options: list[str] | str) -> None:
    model = ScriptedChatModel(
        script=[
            _call(deep_ask_user_tool.name, "q1", question="Welche Variante?", options=options),
            AIMessage(content="Gezeichnet."),
        ]
    )
    harness = deep_harness(model, [deep_ask_user_tool])
    asked = (await harness.turn("Zeichne es", thread_id=THREAD)).state.pending_interaction
    assert asked is not None
    await harness.agent.append_context_message(THREAD, LINE)
    token = bind_reply(Reply(asked["interaction_id"], "2"))
    try:
        await harness.turn("2", thread_id=THREAD)
    finally:
        reset_reply(token)

    assert [message.content for message in model.requests[-1] if message.type == "human"][-1] == "Süd"


async def test_a_line_sent_while_the_answer_is_written_is_read_next_time_and_never_shown_as_the_answer() -> None:
    writing, release = asyncio.Event(), asyncio.Event()

    class Slow(ScriptedChatModel):
        async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
            writing.set()
            await release.wait()
            return self._reply(list(messages), kwargs)

    model = Slow(script=[AIMessage(content="Antwort eins"), AIMessage(content="Antwort zwei")])
    harness = deep_harness(model)
    turn = asyncio.create_task(harness.turn("Frage eins", thread_id=THREAD))
    await writing.wait()
    await harness.agent.append_context_message(THREAD, LINE)
    release.set()
    assert (await turn).result.text == "Antwort eins"
    await harness.turn("Frage zwei", thread_id=THREAD)

    said = [message.content for message in model.requests[-1]]
    assert said.index("Antwort eins") < said.index(LINE) < len(said) - 1


async def test_a_line_that_another_replica_appended_is_not_taken_for_the_answer() -> None:
    harness = deep_harness(ScriptedChatModel(script=[AIMessage(content="Antwort eins")]))
    context = (await harness.turn("Frage eins", thread_id=THREAD)).state
    await harness.agent.append_context_message(THREAD, LINE)
    values = (await harness.agent.graph.aget_state(thread_config(THREAD))).values

    shown = assembled_state(context, values, provider=harness.agent.chat.provider)
    assert answer_text(shown) == "Antwort eins"

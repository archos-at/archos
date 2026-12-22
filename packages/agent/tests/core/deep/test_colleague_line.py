from __future__ import annotations

import asyncio

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.resume import Reply
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import reset_reply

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


async def test_a_line_after_a_question_with_buttons_leaves_the_click_its_meaning() -> None:
    model = ScriptedChatModel(
        script=[
            _call(deep_ask_user_tool.name, "q1", question="Welche Variante?", options=["Nord", "Süd"]),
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

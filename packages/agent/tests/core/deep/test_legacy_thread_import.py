from __future__ import annotations

from types import SimpleNamespace

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END
from langgraph.graph import START
from langgraph.graph import MessagesState
from langgraph.graph import StateGraph

from agent.core import conversation_register as register_mod
from agent.core.deep.harness import DeepChatHarness


def _spoken(request) -> list[tuple[str, str]]:
    return [(m.type, m.content) for m in request[1:] if not m.additional_kwargs]


async def _legacy_thread(saver: InMemorySaver, thread_id: str, messages: list) -> None:
    graph = StateGraph(MessagesState)
    graph.add_node("legacy", lambda _state: {})
    graph.add_edge(START, "legacy")
    graph.add_edge("legacy", END)
    await graph.compile(checkpointer=saver).ainvoke({"messages": messages}, {"configurable": {"thread_id": thread_id}})


async def test_a_legacy_conversation_continues_on_deep_with_its_prose_history():
    saver = InMemorySaver()
    await _legacy_thread(
        saver,
        "conv-moved",
        [
            HumanMessage(content="Fluchtweg in GK 4?"),
            AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {"query": "GK 4"}, "id": "c1"}]),
            ToolMessage(content="results", tool_call_id="c1"),
            AIMessage(content="In GK 4 höchstens 40 m."),
        ],
    )
    deep = deep_harness(
        ScriptedChatModel(script=[AIMessage(content="Auch in GK 5 höchstens 40 m.")]), checkpointer=saver
    )

    run = await deep.turn("Und in GK 5?", thread_id="conv-moved")

    assert run.result.text == "Auch in GK 5 höchstens 40 m."
    assert _spoken(deep.model.requests[0]) == [
        ("human", "Fluchtweg in GK 4?"),
        ("ai", "In GK 4 höchstens 40 m."),
        ("human", "Und in GK 5?"),
    ]


async def test_a_conversation_already_on_deep_is_not_seeded_again():
    model = ScriptedChatModel(script=[AIMessage(content="Eins."), AIMessage(content="Zwei.")])
    deep = deep_harness(model)

    await deep.turn("Erste Frage?", thread_id="conv-deep")
    await deep.turn("Zweite Frage?", thread_id="conv-deep")

    humans = [content for kind, content in _spoken(model.requests[-1]) if kind == "human"]
    assert humans == ["Erste Frage?", "Zweite Frage?"]


async def test_the_chat_agent_is_the_deep_harness(monkeypatch):
    built = deep_harness(ScriptedChatModel()).agent.chat

    async def deep(_config, _builder):
        return built

    monkeypatch.setattr(register_mod, "build_deep_chat", deep)

    agent = await register_mod._build_agent(register_mod.ChatDeepResearcherConfig(), SimpleNamespace())

    assert isinstance(agent, DeepChatHarness) and agent.chat is built

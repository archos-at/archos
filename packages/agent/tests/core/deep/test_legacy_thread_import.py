from __future__ import annotations

from types import SimpleNamespace

from agent_testing.deep_chat import FakeDeepResearch
from agent_testing.deep_chat import Harness
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from agent_testing.deep_chat import legacy_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langgraph.checkpoint.memory import InMemorySaver

from agent.core import conversation_register as register_mod
from agent.core.deep.harness import DeepChatHarness


async def test_a_legacy_conversation_continues_on_deep_with_its_prose_history(legacy_pipeline_bypassed):
    saver = InMemorySaver()
    legacy = legacy_harness(
        ScriptedChatModel(script=[AIMessage(content="In GK 4 höchstens 40 m.")]), FakeDeepResearch()
    )
    legacy.agent._graph.checkpointer = saver
    await Harness("legacy", legacy.agent, legacy.model).turn("Fluchtweg in GK 4?", thread_id="conv-moved")
    deep = deep_harness(
        ScriptedChatModel(script=[AIMessage(content="Auch in GK 5 höchstens 40 m.")]), checkpointer=saver
    )

    run = await deep.turn("Und in GK 5?", thread_id="conv-moved")

    assert run.result.text == "Auch in GK 5 höchstens 40 m."
    assert [(m.type, m.content) for m in deep.model.requests[0][1:]] == [
        ("human", "Fluchtweg in GK 4?"),
        ("ai", "In GK 4 höchstens 40 m."),
        ("human", "Und in GK 5?"),
    ]


async def test_a_conversation_already_on_deep_is_not_seeded_again():
    model = ScriptedChatModel(script=[AIMessage(content="Eins."), AIMessage(content="Zwei.")])
    deep = deep_harness(model)

    await deep.turn("Erste Frage?", thread_id="conv-deep")
    await deep.turn("Zweite Frage?", thread_id="conv-deep")

    humans = [m.content for m in model.requests[-1] if isinstance(m, HumanMessage)]
    assert humans == ["Erste Frage?", "Zweite Frage?"]


async def test_the_chat_agent_is_the_deep_harness(monkeypatch):
    built = deep_harness(ScriptedChatModel()).agent.chat

    async def deep(_config, _builder):
        return built

    monkeypatch.setattr(register_mod, "build_deep_chat", deep)

    agent = await register_mod._build_agent(register_mod.ChatDeepResearcherConfig(), SimpleNamespace())

    assert isinstance(agent, DeepChatHarness) and agent.chat is built

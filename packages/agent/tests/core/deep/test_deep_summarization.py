from __future__ import annotations

import time
from types import SimpleNamespace

from agent_testing.deep_chat import ScriptedChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.store.memory import InMemoryStore

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common import LLMProvider
from agent.common.licensed_text import expand_messages
from agent.common.licensed_text import licensed_expansion_off
from agent.core.deep.backend import ChatBackend
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.turn import TURN_LLM_PROVIDER
from agent.core.deep.summarization import CACHE_TTL_SECONDS
from agent.core.deep.summarization import CALLED_AT_KEY
from agent.core.deep.summarization import LEDGER_HEADING
from agent.core.deep.summarization import ChatSummarization
from agent.core.deep.summarization import snapped_to_turn
from agent.core.deep.summarization import turn_summarizer
from agent.core.models import ConversationState


def _answer(text: str, *, prompt_tokens: int, called_at: float | None = None) -> AIMessage:
    metadata = {CALLED_AT_KEY: called_at} if called_at is not None else {}
    return AIMessage(
        content=text,
        usage_metadata={"input_tokens": prompt_tokens, "output_tokens": 10, "total_tokens": prompt_tokens + 10},
        response_metadata=metadata,
    )


def _middleware() -> ChatSummarization:
    return ChatSummarization(ScriptedChatModel(), ChatBackend(store=InMemoryStore()))


def _conversation(prompt_tokens: int, called_at: float | None = None) -> list:
    return [
        HumanMessage(content="Frage eins"),
        AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {}, "id": "c1"}]),
        ToolMessage(content="Treffer", tool_call_id="c1"),
        _answer("Antwort eins", prompt_tokens=prompt_tokens, called_at=called_at),
        HumanMessage(content="Frage zwei"),
    ]


def test_it_triggers_on_the_reported_prompt_tokens_not_on_the_stored_messages():
    summarization = _middleware()

    assert summarization._should_summarize(_conversation(70_000), total_tokens=10)
    assert not summarization._should_summarize(_conversation(69_000), total_tokens=500_000)


def test_it_compacts_at_turn_start_once_the_cache_is_cold():
    summarization = _middleware()
    cold = time.time() - CACHE_TTL_SECONDS - 5

    assert summarization._should_summarize(_conversation(40_000, called_at=cold), total_tokens=10)
    assert not summarization._should_summarize(_conversation(40_000, called_at=time.time()), total_tokens=10)
    assert not summarization._should_summarize(_conversation(10_000, called_at=cold), total_tokens=10)
    mid_turn = _conversation(40_000, called_at=cold)[:3]
    assert not summarization._should_summarize(mid_turn, total_tokens=10)


def test_the_cut_falls_on_a_turn_boundary():
    messages = _conversation(80_000) + [
        AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {}, "id": "c2"}]),
        ToolMessage(content="Treffer", tool_call_id="c2"),
    ]

    assert snapped_to_turn(messages, 2) == 0
    assert snapped_to_turn(messages, 6) == 4
    assert snapped_to_turn(messages, 4) == 4


async def test_the_summary_carries_a_ledger_of_the_cited_sources_written_by_code():
    registry = SourceRegistry()
    cited = SourceEntry(url="oib-rl_2.pdf#p12", title="OIB-Richtlinie 2", citation_key="oib-rl_2.pdf#p12")
    unread = SourceEntry(url="https://example.com/other", title="Nicht zitiert")
    registry.all_sources = lambda: [cited, unread]
    token = set_session_registry(registry)
    model = ScriptedChatModel(script=[AIMessage(content="Bisher: Fluchtweg 40 m.")])
    summarization = ChatSummarization(model, ChatBackend(store=InMemoryStore()))
    try:
        summary = await summarization._acreate_summary(
            [HumanMessage(content="Frage"), AIMessage(content="40 m [1].\n\n[1] oib-rl_2.pdf#p12")]
        )
    finally:
        reset_session_registry(token)

    assert summary.startswith("Bisher: Fluchtweg 40 m.")
    assert LEDGER_HEADING in summary and "oib-rl_2.pdf#p12: OIB-Richtlinie 2" in summary
    assert "Nicht zitiert" not in summary


async def test_the_summarizer_runs_on_the_turn_model_with_licensed_expansion_off(monkeypatch):
    boot = ScriptedChatModel(model_name="boot")
    turn_model = ScriptedChatModel(model_name="turn", script=[AIMessage(content="Zusammenfassung.")])
    provider = LLMProvider()
    provider.set_default(turn_model)
    seen: list[bool] = []

    import agent.core.deep.summarization as summarization_mod

    real = summarization_mod.licensed_expansion_off

    def watched():
        seen.append(True)
        return real()

    monkeypatch.setattr(summarization_mod, "licensed_expansion_off", watched)
    context = ChatTurnContext(
        conversation_id="c",
        thread_id="c:deep",
        turn=ConversationState(messages=[]),
        extras={TURN_LLM_PROVIDER: provider},
    )
    monkeypatch.setattr(summarization_mod, "get_runtime", lambda: SimpleNamespace(context=context))
    summary = await turn_summarizer(boot)([HumanMessage(content="⟦licensed:abc⟧ Frage")])

    assert summary == "Zusammenfassung."
    assert boot.requests == [] and len(turn_model.requests) == 1
    assert "⟦licensed:abc⟧" in str(turn_model.requests[0][0].content)
    assert seen == [True]


def test_expansion_off_leaves_references_as_tokens():
    messages = [HumanMessage(content="⟦licensed:abc⟧")]

    with licensed_expansion_off():
        assert expand_messages(messages, zero_retention=True) == (messages, None)

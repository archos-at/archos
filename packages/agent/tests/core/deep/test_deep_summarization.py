from __future__ import annotations

import time

import httpx
import openai
import pytest
from agent_testing.deep_chat import ScriptedChatModel
from langchain.agents.middleware import model_retry as langchain_retry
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
from agent.core.deep.backend import chat_backend
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.middleware.turn import TURN_LLM_PROVIDER
from agent.core.deep.summarization import CACHE_TTL_SECONDS
from agent.core.deep.summarization import CALLED_AT_KEY
from agent.core.deep.summarization import LEDGER_HEADING
from agent.core.deep.summarization import TURN_CONTEXT_WINDOW
from agent.core.deep.summarization import ChatSummarization
from agent.core.deep.summarization import CompactionLimits
from agent.core.deep.summarization import compaction_limits
from agent.core.deep.summarization import snapped_to_turn
from agent.core.deep.summarization import turn_context_window
from agent.core.models import ConversationState


def _answer(text: str, *, prompt_tokens: int, called_at: float | None = None) -> AIMessage:
    metadata = {CALLED_AT_KEY: called_at} if called_at is not None else {}
    return AIMessage(
        content=text,
        usage_metadata={"input_tokens": prompt_tokens, "output_tokens": 10, "total_tokens": prompt_tokens + 10},
        response_metadata=metadata,
    )


def _middleware() -> ChatSummarization:
    return ChatSummarization(ScriptedChatModel(), chat_backend(InMemoryStore()))


def _conversation(prompt_tokens: int, called_at: float | None = None) -> list:
    return [
        HumanMessage(content="Frage eins"),
        AIMessage(content="", tool_calls=[{"name": "web_search", "args": {}, "id": "c1"}]),
        ToolMessage(content="Treffer", tool_call_id="c1"),
        _answer("Antwort eins", prompt_tokens=prompt_tokens, called_at=called_at),
        HumanMessage(content="Frage zwei"),
    ]


def _turn_with_window(monkeypatch, window: int | None) -> None:
    import agent.core.deep.summarization as summarization_mod

    context = ChatTurnContext(
        conversation_id="c",
        thread_id="c:deep",
        turn=ConversationState(messages=[]),
        extras={TURN_CONTEXT_WINDOW: window},
    )
    monkeypatch.setattr(summarization_mod, "current_turn_context", lambda: context)


@pytest.mark.parametrize(
    ("model", "window", "compact_at", "keep"),
    [
        ("anthropic/claude-opus-5.5", 1_000_000, 500_000, 150_000),
        ("anthropic/claude-haiku-5.5", 1_000_000, 500_000, 150_000),
        ("openai/gpt-6-luna", 1_050_000, 525_000, 157_500),
        ("a 400k model", 400_000, 200_000, 60_000),
        ("the smallest window the agent group admits", 65_536, 32_768, 9_830),
        ("an unknown model", None, 200_000, 60_000),
    ],
)
def test_it_compacts_at_half_the_model_window_and_at_200k_when_the_window_is_unknown(
    monkeypatch, model, window, compact_at, keep
):
    assert compaction_limits(window) == CompactionLimits(compact_at=compact_at, keep=keep), model
    _turn_with_window(monkeypatch, window)
    summarization = _middleware()

    assert summarization._should_summarize(_conversation(compact_at), total_tokens=10)
    assert not summarization._should_summarize(_conversation(compact_at - 1_000), total_tokens=500_000)


def test_without_a_turn_the_window_is_unknown():
    summarization = _middleware()

    assert summarization._should_summarize(_conversation(200_000), total_tokens=10)
    assert not summarization._should_summarize(_conversation(199_000), total_tokens=500_000)


async def test_the_window_is_the_turn_models_from_the_catalog(monkeypatch):
    import agent.core.deep.summarization as summarization_mod

    asked: list[str | None] = []

    def window(model_id):
        asked.append(model_id)
        return {"anthropic/claude-opus-5.5": 1_000_000}.get(model_id or "")

    monkeypatch.setattr(summarization_mod, "model_context_window", window)
    provider = LLMProvider()
    provider.set_default(ScriptedChatModel(model_name="anthropic/claude-opus-5.5"))
    unknown = LLMProvider()
    unknown.set_default(ScriptedChatModel(model_name="someone/new-model"))

    assert await turn_context_window(provider) == 1_000_000
    assert await turn_context_window(unknown) is None
    assert asked == ["anthropic/claude-opus-5.5", "someone/new-model"]


def test_the_kept_history_follows_the_window(monkeypatch):
    long_turns = []
    for turn in range(8):
        long_turns += [HumanMessage(content=f"Frage {turn} " + "wort " * 4_000), AIMessage(content="Antwort " * 4_000)]
    long_turns.append(HumanMessage(content="Neue Frage"))

    _turn_with_window(monkeypatch, 65_536)
    small = _middleware()._determine_cutoff_index(long_turns)
    _turn_with_window(monkeypatch, 1_000_000)
    large = _middleware()._determine_cutoff_index(long_turns)

    assert 0 < small and large == 0


def test_it_compacts_at_turn_start_once_the_cache_is_cold():
    summarization = _middleware()
    cold = time.time() - CACHE_TTL_SECONDS - 5

    assert summarization._should_summarize(_conversation(80_000, called_at=cold), total_tokens=10)
    assert not summarization._should_summarize(_conversation(80_000, called_at=time.time()), total_tokens=10)
    assert not summarization._should_summarize(_conversation(50_000, called_at=cold), total_tokens=10)
    mid_turn = _conversation(80_000, called_at=cold)[:3]
    assert not summarization._should_summarize(mid_turn, total_tokens=10)


def test_the_cut_falls_on_a_turn_boundary():
    messages = _conversation(80_000) + [
        AIMessage(content="", tool_calls=[{"name": "web_search", "args": {}, "id": "c2"}]),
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
    summarization = ChatSummarization(model, chat_backend(InMemoryStore()))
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
    monkeypatch.setattr(summarization_mod, "current_turn_context", lambda: context)
    summary = await ChatSummarization(boot, chat_backend(InMemoryStore()))._asummarize(
        [HumanMessage(content="⟦licensed:abc⟧ Frage")]
    )

    assert summary == "Zusammenfassung."
    assert boot.requests == [] and len(turn_model.requests) == 1
    assert "⟦licensed:abc⟧" in str(turn_model.requests[0][0].content)
    assert seen == [True]


async def test_the_summarizer_asks_a_failing_provider_again(monkeypatch):
    async def at_once(_delay: float) -> None:
        return None

    monkeypatch.setattr(langchain_retry.asyncio, "sleep", at_once)
    refused = openai.APIStatusError(
        "overloaded", response=httpx.Response(503, request=httpx.Request("POST", "https://m.test")), body=None
    )

    class Recovering(ScriptedChatModel):
        async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
            if not self.requests:
                self.requests.append(list(messages))
                raise refused
            return self._reply(list(messages), kwargs)

    model = Recovering(script=[AIMessage(content="Zusammenfassung.")])
    summary = await ChatSummarization(model, chat_backend(InMemoryStore()))._asummarize([HumanMessage(content="Frage")])

    assert summary == "Zusammenfassung." and len(model.requests) == 2


def test_expansion_off_leaves_references_as_tokens():
    messages = [HumanMessage(content="⟦licensed:abc⟧")]

    with licensed_expansion_off():
        assert expand_messages(messages, zero_retention=True) == (messages, None)

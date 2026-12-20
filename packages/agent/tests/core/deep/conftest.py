from __future__ import annotations

from collections.abc import Callable
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest
from agent_testing.deep_chat import FakeDeepResearch
from agent_testing.deep_chat import Harness
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.common.prompt_store import PromptStore
from agent.core.deep import harness as harness_mod
from agent.core.deep.middleware import prompt as deep_prompt


@pytest.fixture(autouse=True)
def _offline_turn(monkeypatch):
    async def no_drafts():
        return None

    async def unknown_window(provider):
        return None

    monkeypatch.setattr(deep_prompt, "prompt_store", lambda: PromptStore(enabled=False))
    monkeypatch.setattr(harness_mod, "turn_drafts", no_drafts)
    monkeypatch.setattr(harness_mod, "turn_context_window", unknown_window)


@pytest.fixture
def legacy_pipeline_bypassed():
    with (
        patch.object(SourceRegistry, "all_sources", return_value=[SourceEntry(url="https://example.com")]),
        patch("agent.core.answer_pipeline.verify_citations") as verify,
        patch("agent.core.answer_pipeline.sanitize_report") as sanitize,
    ):
        verify.side_effect = lambda content, reg, reference_sources=None, **_: MagicMock(
            verified_report=content, removed_citations=[]
        )
        sanitize.side_effect = lambda content: MagicMock(sanitized_report=content)
        yield


@pytest.fixture
def fake_deep_research() -> FakeDeepResearch:
    return FakeDeepResearch()


@pytest.fixture
def harness(fake_deep_research, legacy_pipeline_bypassed) -> Callable[[list[AIMessage]], Harness]:
    def make(script: list[AIMessage]) -> Harness:
        return deep_harness(ScriptedChatModel(script=list(script)))

    return make

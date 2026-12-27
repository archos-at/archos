from __future__ import annotations

import pytest
from agent_testing.deep_prompt import Stack

from agent.common.prompt_store import PromptStore
from agent.core.deep.middleware import prompt as deep_prompt


@pytest.fixture(autouse=True)
def _bundled_prompt(monkeypatch):
    monkeypatch.setattr(deep_prompt, "prompt_store", lambda: PromptStore(enabled=False))


@pytest.fixture
def stack() -> Stack:
    return Stack()

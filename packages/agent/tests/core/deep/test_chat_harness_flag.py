from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_chat
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import ValidationError

from agent.core import conversation_register as register_mod
from agent.core.conversation import ConversationGraph
from agent.core.conversation_register import ChatDeepResearcherConfig
from agent.core.deep.harness import DeepChatHarness
from agent.core.deep.pinning import PinnedHarness


class _Fn:
    async def ainvoke(self, _state):  # pragma: no cover - never run here
        raise AssertionError


class _Builder:
    async def get_function(self, name):
        return _Fn()

    def get_function_config(self, name):
        return SimpleNamespace(tools=["web_search_tool"], exclude_tools=None)

    async def get_tools(self, tool_names, wrapper_type):
        return []


@pytest.fixture
def built(monkeypatch):
    async def memory(_db):
        return InMemorySaver()

    async def deep(_config, _builder):
        return deep_chat(ScriptedChatModel())

    monkeypatch.setattr(register_mod, "get_checkpointer", memory)
    monkeypatch.setattr(register_mod, "build_deep_chat", deep)

    async def build(**fields):
        return await register_mod._build_agent(ChatDeepResearcherConfig(**fields), _Builder())

    return build


async def test_the_default_harness_is_legacy(built):
    assert ChatDeepResearcherConfig().chat_harness == "legacy"
    assert isinstance(await built(), ConversationGraph)


@pytest.mark.parametrize("mode", ["deep", "compare"])
async def test_deep_and_compare_pin_each_conversation_to_one_harness(built, mode):
    agent = await built(chat_harness=mode)

    assert isinstance(agent, PinnedHarness) and agent.mode == mode
    assert isinstance(agent.deep, DeepChatHarness) and isinstance(agent.legacy, ConversationGraph)


def test_an_unknown_harness_is_refused_at_config_time():
    with pytest.raises(ValidationError):
        ChatDeepResearcherConfig(chat_harness="both")

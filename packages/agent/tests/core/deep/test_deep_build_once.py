from __future__ import annotations

from typing import Any

import deepagents.graph as deepagents_graph
import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_chat
from agent_testing.deep_chat import deep_harness
from agent_testing.deep_chat import web_search_tool
from deepagents.middleware.skills import SkillsMiddleware
from deepagents.profiles.harness.harness_profiles import _HARNESS_PROFILES
from deepagents.profiles.harness.harness_profiles import HarnessProfile
from deepagents.profiles.harness.harness_profiles import register_harness_profile
from langchain_core.messages import AIMessage
from langchain_core.messages import SystemMessage
from langchain_core.tools import tool

from agent.core.deep.build import STATIC_PROMPT_SENTINEL
from agent.core.deep.build import HarnessProfileChangesTheAgent
from agent.core.deep.build import profile_key


@tool(description="Look up a project.")
def project_lookup(name: str) -> str:
    return f"project {name}"


@tool(description="Answer from a norm.")
def norm_lookup(clause: str) -> str:
    return f"norm {clause}"


def _two_turn_script() -> list[AIMessage]:
    return [AIMessage(content="Erste Antwort."), AIMessage(content="Zweite Antwort.")]


async def test_the_graph_is_compiled_once_for_every_turn(monkeypatch):
    compiled: list[Any] = []
    real = deepagents_graph.create_agent
    monkeypatch.setattr(deepagents_graph, "create_agent", lambda *a, **k: compiled.append(1) or real(*a, **k))
    chat = deep_harness(ScriptedChatModel(script=_two_turn_script()))

    await chat.turn("Erste Frage?")
    await chat.turn("Zweite Frage?")

    assert len(compiled) == 1


async def test_tools_are_sorted_and_the_payload_is_byte_identical_across_turns():
    model = ScriptedChatModel(script=_two_turn_script())
    chat = deep_harness(model, [web_search_tool, project_lookup, norm_lookup])

    await chat.turn("Erste Frage?")
    await chat.turn("Zweite Frage?")

    first, second = model.tool_payloads
    assert first == second
    names = [entry["function"]["name"] for entry in first]
    ours = [name for name in names if name in {"web_search_tool", "project_lookup", "norm_lookup"}]
    assert ours == sorted(ours)
    assert {"ls", "read_file", "glob", "grep", "write_file", "edit_file"} <= set(names)
    assert "task" not in names and "execute" not in names


@pytest.mark.parametrize("model_name", ["openai/gpt-6-sol", "anthropic/claude-opus-5", "google/gemini-3-pro"])
async def test_the_system_prompt_is_ours_byte_for_byte_on_every_turn(model_name):
    model = ScriptedChatModel(model_name=model_name, script=_two_turn_script())
    chat = deep_harness(model)

    await chat.turn("Erste Frage?")
    await chat.turn("Zweite Frage?")

    systems = [request[0] for request in model.requests]
    assert all(isinstance(system, SystemMessage) for system in systems)
    assert systems[0].content == systems[1].content == [{"type": "text", "text": STATIC_PROMPT_SENTINEL}]


def test_a_harness_profile_that_changes_the_agent_refuses_the_build():
    model = ScriptedChatModel(model_name="scripted/suffixed")
    register_harness_profile(profile_key(model), HarnessProfile(system_prompt_suffix="Be a coding agent."))
    try:
        with pytest.raises(HarnessProfileChangesTheAgent, match="system_prompt_suffix"):
            deep_chat(model)
    finally:
        _HARNESS_PROFILES.pop(profile_key(model), None)


def _recorded_stack(monkeypatch) -> list[str]:
    seen: list[str] = []
    real = deepagents_graph.create_agent

    def recording(*args, **kwargs):
        seen.extend(m.name for m in kwargs["middleware"])
        return real(*args, **kwargs)

    monkeypatch.setattr(deepagents_graph, "create_agent", recording)
    return seen


class _OfficeSkills(SkillsMiddleware):
    @property
    def name(self) -> str:
        return "SkillsMiddleware"


def test_the_skills_middleware_takes_the_skills_slot_inner_to_ours(monkeypatch):
    seen = _recorded_stack(monkeypatch)
    from agent.core.deep.middleware import skills as skills_slot

    monkeypatch.setattr(
        skills_slot, "middleware", lambda build: [_OfficeSkills(backend=build.backend, sources=["/skills/office/"])]
    )

    deep_chat(ScriptedChatModel())

    assert seen.count("SkillsMiddleware") == 1
    assert seen.index("SummarizationMiddleware") < seen.index("SkillsMiddleware")
    assert seen.index("SkillsMiddleware") > seen.index("PatchToolCallsMiddleware")
    assert seen[-1] == "UnsupportedContentMiddleware"


def test_the_stack_has_our_filesystem_and_summarization_in_their_slots_and_no_subagent(monkeypatch):
    seen = _recorded_stack(monkeypatch)

    deep_chat(ScriptedChatModel())

    assert seen[:4] == [
        "FilesystemMiddleware",
        "_ParentNotifierMiddleware",
        "SummarizationMiddleware",
        "PatchToolCallsMiddleware",
    ]
    assert "SubAgentMiddleware" not in seen
    assert "MemoryMiddleware" not in seen

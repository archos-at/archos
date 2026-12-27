from __future__ import annotations

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import web_search
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.common import LLMProvider
from agent.common.cost_tracking import CostTracker
from agent.common.cost_tracking import UsageEvent
from agent.common.cost_tracking import cost_tracker_var
from agent.core.deep.job import DeepChatJob
from agent.core.models import ResearchAgentState
from agent.core.register import ResearchAgentConfig


async def test_a_background_chat_run_answers_through_the_deep_graph():
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "web_search", "args": {"query": "GK 4"}, "id": "c1"}]),
            AIMessage(content="Höchstens 40 m."),
        ]
    )
    provider = LLMProvider()
    provider.set_default(model)

    result = await DeepChatJob(llm_provider=provider, tools=[web_search]).run(
        ResearchAgentState(messages=[HumanMessage(content="Fluchtweg in GK 4?")])
    )

    assert isinstance(result, ResearchAgentState)
    assert result.messages[-1].content == "Höchstens 40 m."
    assert any(m.type == "tool" and m.tool_call_id == "c1" for m in model.requests[-1])


async def test_a_background_run_stopped_at_the_token_limit_says_so():
    tracker = CostTracker(organization_id="org-1")
    tracker.record(
        UsageEvent(
            model="m",
            requested_model="m",
            generation_id=None,
            prompt_tokens=2_000,
            completion_tokens=0,
            total_tokens=2_000,
            cached_tokens=0,
            reasoning_tokens=0,
            cost_usd=0.0,
            cost_source="usage_field",
            is_byok=None,
        )
    )
    provider = LLMProvider()
    provider.set_default(ScriptedChatModel(script=[AIMessage(content="Die Antwort aus dem, was da ist.")]))
    token = cost_tracker_var.set(tracker)
    try:
        result = await DeepChatJob(
            llm_provider=provider,
            tools=[web_search],
            research_config=ResearchAgentConfig(llm="research_llm", max_input_tokens_per_turn=1_000),
        ).run(ResearchAgentState(messages=[HumanMessage(content="Fluchtweg in GK 4?")]))
    finally:
        cost_tracker_var.reset(token)

    assert result.messages[-1].content == "Die Antwort aus dem, was da ist."
    assert result.research_truncated is True


class _Broken(ScriptedChatModel):
    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        raise ValueError("the provider is gone")


async def test_a_background_run_that_fails_raises_its_own_error_instead_of_answering_with_it():
    provider = LLMProvider()
    provider.set_default(_Broken(script=[]))

    with pytest.raises(ValueError, match="the provider is gone"):
        await DeepChatJob(llm_provider=provider, tools=[web_search]).run(
            ResearchAgentState(messages=[HumanMessage(content="Fluchtweg in GK 4?")])
        )

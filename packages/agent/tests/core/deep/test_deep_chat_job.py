from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import web_search_tool
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.common import LLMProvider
from agent.core.deep.job import DeepChatJob
from agent.core.models import ResearchAgentState


async def test_a_background_chat_run_answers_through_the_deep_graph():
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {"query": "GK 4"}, "id": "c1"}]),
            AIMessage(content="Höchstens 40 m."),
        ]
    )
    provider = LLMProvider()
    provider.set_default(model)

    result = await DeepChatJob(llm_provider=provider, tools=[web_search_tool]).run(
        ResearchAgentState(messages=[HumanMessage(content="Fluchtweg in GK 4?")])
    )

    assert isinstance(result, ResearchAgentState)
    assert result.messages[-1].content == "Höchstens 40 m."
    assert any(m.type == "tool" and m.tool_call_id == "c1" for m in model.requests[-1])

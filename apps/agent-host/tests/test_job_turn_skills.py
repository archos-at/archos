from __future__ import annotations

from unittest.mock import patch

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import web_search_tool
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

import agent.core.register as register_module
from agent.common import LLMProvider
from agent.common.message_utils import content_to_text
from agent.core.deep.head import HEAD_TAG
from agent.core.models import ResearchAgentState
from agent.core.register import ResearchAgentConfig
from agent.project_context import bind_worker_identity
from agent.skills.models import Skill
from agent_host.jobs.agent_construction import _create_agent_instance
from agent_host.registry import get_agent_config

VERIFY = Skill(name="zz-verify-project", description="Prüft das Projekt.", body="# Prüfen", origin="org")


async def test_a_task_run_offers_the_skills_a_chat_turn_by_the_same_person_in_the_same_project_gets():
    model = ScriptedChatModel(script=[AIMessage(content="Erledigt.")])
    provider = LLMProvider()
    provider.set_default(model)
    agent_cls = get_agent_config("researcher").load()
    identity = bind_worker_identity(organization_id="org-1", user_id="user-1", project_id="project-1")

    try:
        with patch.object(register_module, "SkillResolver") as resolver:
            resolver.return_value.resolve.return_value = (VERIFY,)
            job = _create_agent_instance(
                agent_cls=agent_cls,
                llm_provider=provider,
                llm=model,
                tools=[web_search_tool],
                fn_config=ResearchAgentConfig(llm="research_llm", tools=["web_search_tool"]),
                verbose=False,
                callbacks=[],
            )
            await job.run(ResearchAgentState(messages=[HumanMessage(content="/zz-verify-project")]))
    finally:
        identity.var.reset(identity)

    resolver.return_value.resolve.assert_called_once_with("org-1", project_id="project-1", user_id="user-1")
    heads = [content_to_text(m.content) for m in model.requests[0] if HEAD_TAG in (m.additional_kwargs or {})]
    assert any("/skills/zz-verify-project/SKILL.md" in head for head in heads)

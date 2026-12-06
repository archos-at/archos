from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


def _resolve_worker_tool_refs(fn_config: Any) -> list[str]:
    tool_refs = getattr(fn_config, "tools", None)
    if not tool_refs:
        from agent.common import get_all_tool_refs

        return get_all_tool_refs()
    return list(tool_refs)


_BUDGET_GUARDED_AGENT_TYPES = frozenset({"project_intake_agent"})

_JOB_PROFILE_NAMES = {"project_intake_agent": "project_intake_job"}


async def _create_llm_provider(builder: Any, fn_config: Any) -> tuple[Any, Any]:
    from agent.common import AgentGroup
    from agent.common import LLMProvider
    from agent.common import get_langchain_llm

    llm_ref = getattr(fn_config, "llm", None)
    llm = await get_langchain_llm(builder, llm_ref) if llm_ref else None
    provider = LLMProvider()
    provider.set_default(llm, group=AgentGroup.AGENT)
    return provider, llm


def _create_agent_instance(
    agent_cls: type,
    llm_provider,
    llm,
    tools: list,
    fn_config,
    verbose: bool,
    callbacks: list,
    job_id: str | None = None,
):
    configured = _configured_agent(agent_cls, llm_provider, tools, fn_config, verbose, callbacks, job_id)
    if configured is not None:
        return configured
    return _constructed_by_convention(agent_cls, llm_provider, llm, tools, fn_config, verbose, callbacks)


def _configured_agent(agent_cls, llm_provider, tools, fn_config, verbose, callbacks, job_id) -> Any:
    from agent.agents.intake.register import ProjectIntakeAgentConfig
    from agent.core.register import ResearchAgentConfig

    if isinstance(fn_config, ProjectIntakeAgentConfig):
        return agent_cls(
            llm_provider=llm_provider,
            tools=tools,
            verbose=verbose,
            callbacks=callbacks,
            max_tool_steps=fn_config.max_tool_steps,
            max_run_seconds=fn_config.max_run_seconds,
            job_id=job_id,
        )

    if isinstance(fn_config, ResearchAgentConfig):
        return agent_cls(
            llm_provider=llm_provider, tools=tools, verbose=verbose, callbacks=callbacks, research_config=fn_config
        )

    return None


def _constructed_by_convention(agent_cls, llm_provider, llm, tools, fn_config, verbose, callbacks) -> Any:
    shapes = (
        {"llm_provider": llm_provider, "tools": tools, "verbose": verbose},
        {"llm": llm, "tools": tools},
    )
    for shape in shapes:
        try:
            return agent_cls(**shape, callbacks=callbacks)
        except TypeError:
            continue
    return agent_cls(callbacks=callbacks)

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from agent.common.plan_documents import PlanDocuments

from .job_cancellation import CancellationMonitor
from .job_cancellation import run_with_cancellation


async def _run_agent(
    agent,
    input_text: str,
    monitor: CancellationMonitor,
    data_sources: list[str] | None = None,
    user_info: dict | None = None,
    plan_documents: PlanDocuments | None = None,
    project_context: str | None = None,
    platform_lessons: str | None = None,
    org_instructions: str | None = None,
    organization_id: str | None = None,
) -> Any:
    fields = {
        "data_sources": data_sources,
        "user_info": user_info,
        "plan_documents": plan_documents,
        "project_context": project_context,
        "platform_lessons": platform_lessons,
        "org_instructions": org_instructions,
        "organization_id": organization_id,
    }
    return await run_with_cancellation(agent.run(_state(agent.state_model, input_text, fields)), monitor)


def _state(state_model: type[BaseModel], input_text: str, fields: dict[str, Any]) -> BaseModel:
    from langchain_core.messages import HumanMessage

    declared = {name: value for name, value in fields.items() if value is not None and name in state_model.model_fields}
    return state_model(messages=[HumanMessage(content=input_text)], **declared)

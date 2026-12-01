from __future__ import annotations

from typing import Any
from typing import NotRequired

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware import hook_config
from langchain_core.messages import AIMessage

from agent.core.deep.stack import BuildContext


class HandoffState(AgentState):
    run_id: NotRequired[str | None]
    run_message_id: NotRequired[str | None]
    routing_decision: NotRequired[str | None]
    escalation_reason: NotRequired[str | None]
    deep_research_declined: NotRequired[bool | None]
    job_admission_rejected: NotRequired[bool | None]
    retry_after_seconds: NotRequired[int | None]
    handoff_answer: NotRequired[str | None]
    citations_removed: NotRequired[dict[str, Any] | None]


TURN_FIELDS: tuple[str, ...] = (
    "run_id",
    "run_message_id",
    "routing_decision",
    "escalation_reason",
    "job_admission_rejected",
    "retry_after_seconds",
    "handoff_answer",
    "citations_removed",
)


class HandoffMiddleware(AgentMiddleware):
    state_schema = HandoffState

    async def abefore_agent(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        stale = {field: None for field in TURN_FIELDS if state.get(field) is not None}
        return stale or None

    @hook_config(can_jump_to=["end"])
    async def abefore_model(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        if state.get("run_id"):
            return {"jump_to": "end"}
        report = state.get("handoff_answer")
        if report:
            return {"messages": [AIMessage(content=report)], "handoff_answer": None, "jump_to": "end"}
        return None


def middleware(build: BuildContext) -> list[Any]:
    return [HandoffMiddleware()]

from __future__ import annotations

from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langgraph.runtime import Runtime

from agent.core.deep.resume import FOLLOW_UP
from agent.core.deep.stack import BuildContext


class FollowUpAfterUnansweredMiddleware(AgentMiddleware):
    async def abefore_model(self, state: AgentState, runtime: Runtime[Any]) -> dict[str, Any] | None:
        follow_up = (getattr(runtime.context, "extras", None) or {}).get(FOLLOW_UP)
        if not follow_up or any(message.id == follow_up[0].id for message in state["messages"]):
            return None
        return {"messages": list(follow_up)}


def middleware(build: BuildContext) -> list[Any]:
    return [FollowUpAfterUnansweredMiddleware()]

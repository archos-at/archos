from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any
from typing import Literal
from typing import TypedDict

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware import hook_config
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.runtime import Runtime
from langgraph.types import Command
from langgraph.types import interrupt

from agent.auth.request_identity import headless_turn_requested
from agent.common import content_to_text
from agent.common.door_operations import is_workspace_call
from agent.common.tool_facts import Awaited
from agent.common.tool_facts import awaited_call_of
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import person_was_asked
from agent.common.tool_facts import with_facts
from agent.common.turn_budget import without_turn_budget
from agent.common.waiting_calls import letting_calls_wait
from agent.core.answer_pipeline import this_turn
from agent.core.deep.resume import ASK_USER
from agent.core.deep.resume import NOT_ANSWERED
from agent.core.deep.stack import BuildContext
from agent.tools.workspace.decided_calls import outcome_of

from .grounding import with_result_replaced

logger = logging.getLogger(__name__)

MAX_APPROVALS_PER_TURN = 12

Evict = Callable[[ToolMessage], Awaitable[ToolMessage]]


class ApprovalRequest(TypedDict):
    kind: Literal["approval"]
    question: str
    proposal_id: str


def next_to_ask(messages: Sequence[Any]) -> ToolMessage | None:
    turn = this_turn(messages)
    if headless_turn_requested() or sum(map(person_was_asked, turn)) >= MAX_APPROVALS_PER_TURN:
        return None
    return next((message for message in turn if awaited_call_of(message)), None)


def _put_to_the_person(call: Awaited) -> bool:
    asked = ApprovalRequest(kind="approval", question=call.summary, proposal_id=call.proposal_id)
    return interrupt(asked) != NOT_ANSWERED


async def _as_it_was(message: ToolMessage) -> ToolMessage:
    return message


class ApprovalMiddleware(AgentMiddleware):
    def __init__(self, *, may_ask: bool, evict: Evict = _as_it_was) -> None:
        super().__init__()
        self._may_ask = may_ask
        self._evict = evict

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        asks = self._may_ask and is_workspace_call(str(request.tool_call.get("name") or ""))
        with letting_calls_wait(asks and not headless_turn_requested()):
            return await handler(request)

    @hook_config(can_jump_to=["model"])
    async def abefore_model(self, state: AgentState, runtime: Runtime[Any]) -> dict[str, Any] | None:
        waiting = [message for message in state["messages"] if awaited_call_of(message)]
        if not waiting:
            return None
        asked = next_to_ask(state["messages"])
        if asked is None:
            return {"messages": [await self._decided(message) for message in waiting]}
        answered = _put_to_the_person(awaited_call_of(asked))
        settled = [asked] if answered else waiting
        logger.info("Approval: %s; %d of %d waiting call(s) settled", answered, len(settled), len(waiting))
        return {
            "messages": [await self._decided(message, asked=message is asked) for message in settled],
            "jump_to": "model",
        }

    async def _decided(self, message: ToolMessage, *, asked: bool = False) -> ToolMessage:
        with collecting_facts() as facts:
            outcome = await outcome_of(awaited_call_of(message))
        facts.person_asked = asked
        waited = content_to_text(message.content)
        budget = waited.removeprefix(without_turn_budget(waited))
        decided = message.model_copy(update={"content": outcome + budget, "artifact": with_facts(None, facts)})
        return await self._evict(with_result_replaced(decided))


def middleware(build: BuildContext) -> list[Any]:
    may_ask = any(getattr(tool, "name", "") == ASK_USER for tool in build.tools)
    return [ApprovalMiddleware(may_ask=may_ask, evict=build.evict or _as_it_was)]

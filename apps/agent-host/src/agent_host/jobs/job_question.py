from __future__ import annotations

import logging
from datetime import UTC
from datetime import datetime
from typing import TYPE_CHECKING
from typing import Any

from agent.common.wire_v2 import InteractionRequestValue
from agent.common.wire_v2 import TurnResult
from agent.core.deep.job import RunChat
from agent.turn.response import answer_message_id
from agent.turn.response import finished

from ..internal_api import post_internal_conversation_message
from ..turn_record import turn_row_metadata
from .job_status import _update_status_if_not_terminal
from .outcome_notify import notify_job_outcome

if TYPE_CHECKING:
    from .agent_job import JobRequest
    from .agent_job import JobScope

logger = logging.getLogger(__name__)


class QuestionNotDeliveredError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("the run's question could not be put into its chat")


def run_chat_id(run_id: str) -> str:
    return f"s_{run_id.replace('-', '_')}"


def own_chat_of(request: JobRequest, checkpoint_db: str | None) -> RunChat | None:
    conversation = request.parent_conversation_id
    if not checkpoint_db or not request.run_id or conversation != run_chat_id(request.run_id):
        return None
    return RunChat(conversation_id=conversation, checkpoint_db=checkpoint_db)


async def finish_asking(scope: JobScope, request: JobRequest, result: Any) -> None:
    """Ends the job, not the run: the question stands in the run's chat until a person answers it there."""
    from nat.front_ends.fastapi.async_jobs.job_store import JobStatus

    conversation = str(request.parent_conversation_id)
    asked = InteractionRequestValue.model_validate(result.pending_interaction)
    message = finished(
        TurnResult(
            message_id=answer_message_id(conversation, request.job_id), text=asked.text, pending_interaction=asked
        )
    )
    delivered = await post_internal_conversation_message(
        conversation_id=conversation,
        organization_id=request.organization_id,
        message_id=message.result.message_id,
        role="assistant",
        text=message.result.text,
        message_type="prompt",
        metadata=turn_row_metadata(message),
        created_at=datetime.now(UTC).isoformat(),
    )
    if not delivered or not await notify_job_outcome(
        job_id=request.job_id, usage_context=request.usage_context, status="waiting", expect_run=request.expect_run
    ):
        raise QuestionNotDeliveredError
    if scope.ledger is not None:
        scope.ledger.note_waiting()
    await _update_status_if_not_terminal(scope.job_store, request.job_id, JobStatus.SUCCESS, output={"waiting": True})
    logger.info("Job %s asked the person and waits in its chat", request.job_id)

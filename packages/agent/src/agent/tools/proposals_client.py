from __future__ import annotations

import logging
import uuid
from typing import Any
from typing import Literal

from agent import project_context
from agent.cards.registry import CardRegistry
from agent.common.merged_routes import merged_call
from agent.observability.retrieval_trace import emit_step_span

logger = logging.getLogger(__name__)

PROPOSAL_CREATE = "proposal-create"

ProposalKind = Literal["file_operation", "memory", "project_profile"]


def proposal_request(kind: ProposalKind, payload: dict[str, Any], *, card_index: int | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {"kind": kind, "payload": payload}
    if card_index is not None and project_context.get_conversation_id_from_context():
        body["originCardIndex"] = card_index
    return body


def _proposal_id(body: dict[str, Any] | None) -> str | None:
    value = (body or {}).get("id")
    if not isinstance(value, str):
        return None
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return None


async def create_proposal(kind: ProposalKind, payload: dict[str, Any], *, card_index: int | None = None) -> str | None:
    from agent.tools.workspace.client import WorkspaceError
    from agent.tools.workspace.register import read_operation_result

    observed = {"kind": kind, "card_index": card_index}
    body = proposal_request(kind, payload, card_index=card_index)
    try:
        result = await read_operation_result(*merged_call(PROPOSAL_CREATE, {"body": body}))
    except WorkspaceError as exc:
        logger.warning("Proposal (%s) not stored, card keeps its old path: %s", kind, exc)
        emit_step_span(
            "proposals.create", observed, {"outcome": "fallback", "reason": "unreachable", "status": exc.status}
        )
        return None
    if result is None:
        emit_step_span("proposals.create", observed, {"outcome": "fallback", "reason": "no_envelope"})
        return None
    if result.is_error:
        status = (result.problem or {}).get("status")
        logger.warning("Proposal (%s) refused by the door (%s), card keeps its old path", kind, status)
        emit_step_span("proposals.create", observed, {"outcome": "fallback", "reason": "refused", "status": status})
        return None
    proposal_id = _proposal_id(result.structured)
    if proposal_id is None:
        logger.warning("proposal-create answered without a usable id (%s); card keeps its old path", kind)
        emit_step_span("proposals.create", observed, {"outcome": "fallback", "reason": "no_id"})
        return None
    emit_step_span(
        "proposals.create", observed, {"outcome": "created", "status": (result.structured or {}).get("status")}
    )
    return proposal_id


async def add_card(
    registry: CardRegistry, card: dict[str, Any], *, kind: ProposalKind, payload: dict[str, Any]
) -> str | None:
    index = len(registry)
    registry.add({key: value for key, value in card.items() if key != "proposal_id"})
    proposal_id = await create_proposal(kind, payload, card_index=index)
    if proposal_id is not None:
        registry.replace(index, {**card, "proposal_id": proposal_id})
    return proposal_id

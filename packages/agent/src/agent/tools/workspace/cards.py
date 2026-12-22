from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from typing import Any
from typing import get_args

from pydantic import ValidationError

from agent.cards.models import answer_card_adapter
from agent.cards.registry import get_card_registry
from agent.cards.revision_compare_card import TriageKind

logger = logging.getLogger(__name__)

CARD_TYPE = "operation_proposal"

PROPOSAL_KEY = "proposal"

PROPOSE_DECISION = "propose"

WAITS = "waits"
DONE = "done"


@dataclass(frozen=True)
class OperationProposal:
    proposal_id: str
    operation: str
    summary: str
    input: dict[str, Any] | None = None
    standing: str = WAITS


def _stated_proposal(records: dict[str, Any], structured: dict[str, Any] | None) -> dict[str, Any]:
    stated = records.get(PROPOSAL_KEY)
    if isinstance(stated, dict):
        return stated
    if structured is None or structured.get("decision") != PROPOSE_DECISION:
        return {}
    return {**structured, "id": structured.get("proposalId")}


def proposal_from(records: dict[str, Any], structured: dict[str, Any] | None) -> OperationProposal | None:
    stated = _stated_proposal(records, structured)
    proposal_id, operation, summary = (stated.get(key) for key in ("id", "operation", "summary"))
    if not (isinstance(proposal_id, str) and isinstance(operation, str) and isinstance(summary, str)):
        return None
    try:
        proposal_id = str(uuid.UUID(proposal_id))
    except ValueError:
        return None
    if not operation.strip() or not summary.strip():
        return None
    asked = stated.get("input")
    return OperationProposal(
        proposal_id=proposal_id,
        operation=operation,
        summary=summary,
        input={key: value for key, value in asked.items() if value is not None} if isinstance(asked, dict) else None,
        standing=str(stated.get("standing") or WAITS),
    )


def emit_operation_proposal_card(proposal: OperationProposal, call_input: dict[str, Any] | None) -> bool:
    registry = get_card_registry()
    if registry is None:
        return False
    if any(card.get("proposal_id") == proposal.proposal_id for card in registry.snapshot()):
        return True
    try:
        card = answer_card_adapter.validate_python(
            {
                "type": CARD_TYPE,
                "title": proposal.summary,
                "operation": proposal.operation,
                "input": proposal.input or call_input or {},
                "proposal_id": proposal.proposal_id,
            }
        ).model_dump(exclude_none=True)
    except ValidationError:
        logger.exception("Failed to build operation_proposal card (operation=%s)", proposal.operation)
        return False
    registry.add(card)
    logger.info("Showed operation %s as proposal %s", proposal.operation, proposal.proposal_id)
    return True


REVISION_COMPARE_OPERATION = "document-revision-compare"
REVISION_COMPARE_CARD_TYPE = "revision_compare"


def _compare_changes(structured: dict[str, Any], page: int) -> list[dict[str, Any]]:
    from agent.tools.look.cards import clamp_region

    changes: list[dict[str, Any]] = []
    for item in structured.get("regions") or []:
        if not isinstance(item, dict) or item.get("page") != page:
            continue
        box = clamp_region([item.get("x"), item.get("y"), item.get("w"), item.get("h")])
        label = str(item.get("label") or "").strip()[:200]
        if box is not None and label:
            changes.append({"region": box, "label": label, **_compare_triage(item.get("triage"))})
    return changes


def _compare_triage(value: object) -> dict[str, Any]:
    if not isinstance(value, dict):
        return {}
    kind, sure, matters = value.get("kind"), value.get("sure"), value.get("matters")
    shares = (sure, matters)
    if kind not in get_args(TriageKind) or not all(isinstance(n, int | float) and 0 <= n <= 1 for n in shares):
        return {}
    return {"triage": {"kind": kind, "sure": float(sure), "matters": float(matters)}}


def _compare_summary(structured: dict[str, Any]) -> list[str]:
    return [line.strip()[:400] for line in structured.get("summary") or [] if isinstance(line, str) and line.strip()]


def _compare_name(structured: dict[str, Any], key: str) -> str | None:
    value = structured.get(key)
    name = value.strip()[:255] if isinstance(value, str) else ""
    return name or None


def _compare_alignment(structured: dict[str, Any]) -> list[float] | None:
    value = structured.get("alignment")
    matrix = value.get("matrix") if isinstance(value, dict) else value
    if not isinstance(matrix, list) or len(matrix) != 6:
        return None
    return matrix if all(isinstance(number, int | float) for number in matrix) else None


def emit_revision_compare_card(structured: object, call_input: dict[str, Any] | None) -> int | None:
    registry = get_card_registry()
    if registry is None or not isinstance(structured, dict) or not isinstance(call_input, dict):
        return None
    params, body = call_input.get("params"), call_input.get("body")
    if not isinstance(params, dict) or not isinstance(body, dict):
        return None
    try:
        page = int(body.get("page") or 1)
    except TypeError, ValueError:
        return None
    summary = _compare_summary(structured)
    if not summary:
        return None
    try:
        card = answer_card_adapter.validate_python(
            {
                "type": REVISION_COMPARE_CARD_TYPE,
                "older_id": body.get("older"),
                "newer_id": params.get("id"),
                "older_name": _compare_name(structured, "older_name"),
                "newer_name": _compare_name(structured, "newer_name"),
                "page": page,
                "changes": _compare_changes(structured, page),
                "summary": summary,
                "alignment": _compare_alignment(structured),
            }
        ).model_dump(exclude_none=True)
    except ValidationError:
        logger.warning("The revision comparison could not be shown as a card", exc_info=True)
        return None
    pair = (card["older_id"], card["newer_id"], card["page"])
    for index, shown in enumerate(registry.snapshot()):
        if (
            shown.get("type") == REVISION_COMPARE_CARD_TYPE
            and (
                shown.get("older_id"),
                shown.get("newer_id"),
                shown.get("page"),
            )
            == pair
        ):
            return index + 1
    registry.add(card)
    return len(registry)


def _task_text(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def emit_task_card(body: dict[str, Any], *, goal: str, kind: str) -> bool:
    registry = get_card_registry()
    if registry is None:
        return False

    task_id = _task_text(body.get("taskId"))
    if not task_id:
        logger.warning("Task API answered without a task id; no card emitted")
        return False

    card = {
        "type": "task_created",
        "task_id": task_id,
        "kind": _task_text(body.get("kind")) or kind,
        "title": _task_text(body.get("title")) or goal,
        "goal": goal,
        "due_at": _task_text(body.get("dueAt")),
        "conversation_id": _task_text(body.get("conversationId")),
    }
    try:
        validated = answer_card_adapter.validate_python(card).model_dump(exclude_none=True)
    except ValidationError:
        logger.exception("Failed to build task_created card for %s", task_id)
        return False
    registry.add(validated)
    logger.info("Emitted task_created card (task=%s kind=%s)", task_id, card["kind"])
    return True

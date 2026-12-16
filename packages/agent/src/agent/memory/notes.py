from __future__ import annotations

import logging
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from agent.common.bff_http import SignedEnvelope
from agent.common.merged_routes import merged_call
from agent.knowledge.personal_memory import VALID_PERSONAL_KINDS
from agent.knowledge.project_memory import VALID_CONFIDENCES
from agent.knowledge.project_memory import VALID_KINDS
from agent.knowledge.project_memory import VALID_PROVENANCES
from agent.knowledge.project_memory import looks_like_personal_data
from agent.knowledge.project_memory import looks_like_secret
from agent.knowledge.project_memory import memory_topic
from agent.knowledge.project_memory import record_note_write
from agent.knowledge.project_memory import record_turn_memory_write
from agent.knowledge.project_memory import turn_answer_message
from agent.tools.workspace.client import CALL_OPERATION
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.client import call_tool_result

logger = logging.getLogger(__name__)

MEMORY_NOTE = "memory-note-create"
PROJECT_NOTE = "project-memory-create"
OFFICE_NOTE = "organization-memory-create"
PERSONAL_NOTE = "personal-memory-create"
FORGET_PERSONAL_NOTE = "personal-memory-forget"

SCOPE_OF = {PROJECT_NOTE: "project", OFFICE_NOTE: "organization", PERSONAL_NOTE: "personal"}
NOTE_OF_SCOPE = {scope: operation for operation, scope in SCOPE_OF.items()}

TEMPORARY_CONVERSATION = "TEMPORARY_CONVERSATION"
CROSS_PROJECT_MEMORY = "CROSS_PROJECT_MEMORY"
ORG_MEMORY_DISABLED = "ORG_MEMORY_DISABLED"

MAX_CONTENT_CHARS = 2000


class NoteRefused(Exception):
    def __init__(self, text: str, *, status: int | None, code: str | None) -> None:
        super().__init__(text)
        self.status = status
        self.code = code


def refusal_of(result: ToolResult) -> NoteRefused | None:
    if not result.is_error:
        return None
    problem = result.problem or {}
    status = problem.get("status")
    code = problem.get("code")
    return NoteRefused(
        result.text,
        status=status if isinstance(status, int) else None,
        code=code if isinstance(code, str) else None,
    )


def project_note_body(
    *,
    kind: str,
    content: str,
    confidence: str = "medium",
    provenance_type: str = "agent",
    supersedes_content: str | None = None,
    salience: float | None = None,
    restricted_collections: Sequence[str] | None = None,
    restriction_judge: Mapping[str, object] | None = None,
    topic: str | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "kind": kind,
        "content": content.strip()[:MAX_CONTENT_CHARS],
        "confidence": confidence,
        "provenanceType": provenance_type if provenance_type in VALID_PROVENANCES else "agent",
    }
    if supersedes_content and supersedes_content.strip():
        body["supersedesContent"] = supersedes_content.strip()[:MAX_CONTENT_CHARS]
    if salience is not None:
        body["salience"] = max(0.0, min(1.0, float(salience)))
    if restricted_collections:
        body["restrictedCollections"] = sorted(set(restricted_collections))
    if restriction_judge:
        body["restrictionJudge"] = dict(restriction_judge)
    if kept_topic := memory_topic(topic):
        body["topic"] = kept_topic
    return body


def _call(envelope: SignedEnvelope, name: str, operation_input: dict[str, Any]) -> dict[str, Any]:
    operation, sent = merged_call(name, operation_input)
    result = call_tool_result(
        CALL_OPERATION,
        {"name": operation, "input": sent},
        envelope,
        answer_message_id=turn_answer_message(),
    )
    refused = refusal_of(result)
    if refused is not None:
        raise refused
    return result.structured or {}


def insert_memory_item(
    *,
    envelope: SignedEnvelope,
    project_id: str,
    kind: str,
    content: str,
    confidence: str = "medium",
    **fields: Any,
) -> str | None:
    if kind not in VALID_KINDS:
        raise ValueError(f"Invalid kind '{kind}'. Must be one of: {sorted(VALID_KINDS)}")
    if confidence not in VALID_CONFIDENCES:
        raise ValueError(f"Invalid confidence '{confidence}'. Must be one of: {sorted(VALID_CONFIDENCES)}")
    if looks_like_personal_data(content):
        logger.info("Memory item not recorded: content matches a personal-data shape")
        return None
    body = project_note_body(kind=kind, content=content, confidence=confidence, **fields)
    try:
        answer = _call(envelope, MEMORY_NOTE, {"body": {"scope": "project", "projectId": project_id, **body}})
    except NoteRefused as refused:
        if refused.status == 404:
            return None
        raise
    return record_note_write(answer, body, scope="project")


@dataclass(frozen=True)
class PersonalMemoryWrite:
    id: str
    created: bool


def insert_personal_memory_item(
    *,
    envelope: SignedEnvelope,
    kind: str,
    content: str,
    provenance_type: str = "agent",
    topic: str | None = None,
) -> PersonalMemoryWrite | None:
    if kind not in VALID_PERSONAL_KINDS:
        raise ValueError(f"Invalid kind '{kind}'. Must be one of: {sorted(VALID_PERSONAL_KINDS)}")
    if looks_like_secret(content):
        logger.info("Personal note not recorded: content matches a secret shape")
        return None
    body: dict[str, Any] = {
        "kind": kind,
        "content": content.strip()[:MAX_CONTENT_CHARS],
        "provenanceType": provenance_type if provenance_type in VALID_PROVENANCES else "agent",
    }
    if kept_topic := memory_topic(topic):
        body["topic"] = kept_topic
    answer = _call(envelope, MEMORY_NOTE, {"body": {"scope": "personal", **body}})
    written = personal_write_of(answer)
    if written is None:
        raise NoteRefused("the personal-memory operation answered without an item id", status=None, code=None)
    record_turn_memory_write(body["content"])
    return written


def personal_write_of(answer: Mapping[str, Any]) -> PersonalMemoryWrite | None:
    item = answer.get("item")
    item_id = item.get("id") if isinstance(item, dict) else None
    return PersonalMemoryWrite(id=str(item_id), created=answer.get("created") is not False) if item_id else None


ForgetRefusal = Literal["not_found", "curated"]


@dataclass(frozen=True)
class PersonalMemoryForget:
    removed_id: str | None
    refused: ForgetRefusal | None


def forget_of(answer: Mapping[str, Any]) -> PersonalMemoryForget | None:
    removed, refused = answer.get("removedId"), answer.get("refused")
    if removed:
        return PersonalMemoryForget(removed_id=str(removed), refused=None)
    if refused in ("not_found", "curated"):
        return PersonalMemoryForget(removed_id=None, refused=refused)
    return None


def forget_personal_memory_item(*, envelope: SignedEnvelope, content: str) -> PersonalMemoryForget:
    answer = _call(envelope, FORGET_PERSONAL_NOTE, {"body": {"content": content.strip()[:MAX_CONTENT_CHARS]}})
    forgot = forget_of(answer)
    if forgot is None:
        raise NoteRefused("the forget operation answered neither a note nor a reason", status=None, code=None)
    return forgot

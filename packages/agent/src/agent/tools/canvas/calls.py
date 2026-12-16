from __future__ import annotations

import asyncio
import logging
from typing import Any

from agent import project_context
from agent.common.bff_http import SignedEnvelope
from agent.common.merged_routes import merged_call
from agent.common.source_kinds import PERSONAL_SHELF_COLLECTION_PREFIX
from agent.knowledge.base import SESSION_COLLECTION_PREFIX
from agent.observability.langfuse_trace_attributes import add_trace_tag
from agent.observability.retrieval_trace import emit_step_span
from agent.turn.response import turn_answer_message_id

from .client import CanvasRequestError
from .client import post_canvas
from .target import Target

logger = logging.getLogger(__name__)

FEATURE_TAG = "feature:canvas"


class Refused(Exception):
    def __init__(self, message: str, code: str = "invalid_arguments") -> None:
        super().__init__(message)
        self.message = message
        self.code = code


NO_ENVELOPE = (
    "Error: This run has no signed session credential, so you cannot read or write in any document. Do not retry."
)
NO_DOCUMENT = (
    "Which document? This chat belongs to no document, and none is open. Name it by the file name from the "
    "overview, or ask which one is meant."
)
FORBIDDEN = (
    "Not possible: The person may not change anything on this document, or this chat may not read it. "
    "Tell them so; do not retry."
)
DOCUMENT_GONE = (
    "This document does not exist (any more), it is not yet released, or this chat may not read it. Do not retry."
)
ANNOTATION_GONE = (
    "This annotation does not exist (any more) on the document. Read `annotation_list` and use its id or number."
)
CONFLICT = "Someone has just changed the annotations. Re-read them with `annotation_list` before you continue."
DELETE_FORBIDDEN = (
    "Not possible: The person can delete only annotations they set themselves, and only if they may change "
    "this document. Tell them so; resolving (`issue-change` `act: update` with `status` `resolved`, through "
    "`call_operation`) works if they want it."
)
DELETE_KEPT_REASONS = frozenset({"mark-discussed", "mark-carried"})
DELETE_KEPT = (
    "Not deleted: Others have replied in this annotation's thread, or it was carried over between documents. "
    "It stays so that its thread and its number are kept. Tell the person so; resolving "
    "(`issue-change` `act: update` with `status` `resolved`, through `call_operation`) works if they want it."
)
ASSIGNEE_UNCLEAR = (
    "Unclear who is meant ({detail}). Ask the person whom they mean, then use the full name; nothing was changed."
)
AGENT_DIRECT_EDITS_OFF = "agent-direct-edits-off"
PROPOSE_ONLY_MARK = (
    "Not set: This office lets you only propose annotations. Set it again without `proposed` false, as a "
    "proposal, and tell the person they can take it over in the document."
)
PROPOSE_ONLY_CHANGE = (
    "Not changed: This office lets you only propose annotations, not change or delete them. Tell the "
    "person they can do this in the document themselves; do not retry."
)
UNREACHABLE = (
    "Error: The document is not reachable right now. Tell the person it did not work; do not retry in the same answer."
)


def envelope() -> SignedEnvelope:
    header, signature = project_context.get_request_envelope_from_context()
    if not header or not signature:
        raise Refused(NO_ENVELOPE, "no_envelope")
    return SignedEnvelope(header=header, signature=signature)


def _with_answer(payload: dict[str, Any]) -> dict[str, Any]:
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return payload
    return {**payload, "answerMessageId": turn_answer_message_id(conversation_id)}


_ON_ONE_MARK = frozenset({"reply", "update", "delete"})


def refusal_for(exc: CanvasRequestError, operation: str) -> Refused:
    if exc.reason == "no-document-subject":
        return Refused(NO_DOCUMENT, "no_document_subject")
    if exc.reason == AGENT_DIRECT_EDITS_OFF:
        message = PROPOSE_ONLY_MARK if operation == "create" else PROPOSE_ONLY_CHANGE
        return Refused(message, "agent_direct_edits_off")
    if exc.reason in ("assignee-unknown", "assignee-ambiguous"):
        return Refused(ASSIGNEE_UNCLEAR.format(detail=exc), "assignee_unclear")
    if exc.reason in DELETE_KEPT_REASONS:
        return Refused(DELETE_KEPT, "delete_kept")
    if exc.status == 403:
        return Refused(DELETE_FORBIDDEN if operation == "delete" else FORBIDDEN, "forbidden")
    if exc.status == 404:
        return Refused(ANNOTATION_GONE if operation in _ON_ONE_MARK else DOCUMENT_GONE, "not_found")
    if exc.status == 409:
        return Refused(CONFLICT, "conflict")
    if exc.status in (400, 422):
        return Refused(f"Error: The request was rejected ({exc}). Correct the arguments.", "invalid")
    return Refused(UNREACHABLE, "unreachable")


ANNOTATION_LIST = "annotation-list"
DOCUMENT_GET = "document-get"


def _door_refusal(text: str, problem: dict[str, Any] | None) -> CanvasRequestError:
    problem = problem or {}
    details = problem.get("details") if isinstance(problem.get("details"), dict) else {}
    status = problem.get("status")
    reason = details.get("reason")
    return CanvasRequestError(
        str(problem.get("detail") or text),
        status=status if isinstance(status, int) else None,
        code=problem.get("code") if isinstance(problem.get("code"), str) else None,
        reason=reason if isinstance(reason, str) else None,
    )


def _box(mark: dict[str, Any]) -> list[float]:
    points = [point for point in mark.get("points") or [] if isinstance(point, list) and len(point) >= 2]
    if points:
        xs, ys = [point[0] for point in points], [point[1] for point in points]
        return [min(xs), min(ys), max(xs), max(ys)]
    x, y = mark.get("x") or 0, mark.get("y") or 0
    return [x, y, x + (mark.get("w") or 0), y + (mark.get("h") or 0)]


def listed_mark(mark: dict[str, Any]) -> dict[str, Any]:
    passage = mark.get("passage") if isinstance(mark.get("passage"), dict) else {}
    return {
        "id": mark.get("id"),
        "number": mark.get("number"),
        "page": mark.get("page"),
        "shape": mark.get("shape"),
        "box": _box(mark),
        "points": mark.get("points"),
        "reading": mark.get("reading"),
        "kind": mark.get("kind"),
        "status": mark.get("status"),
        "authorKind": mark.get("authorKind"),
        "body": mark.get("body"),
        "basis": mark.get("basis"),
        "finding": mark.get("finding"),
        "passage": passage.get("exact"),
        "alsoIn": [
            {key: entry.get(key) for key in ("documentName", "number", "page")}
            for entry in mark.get("alsoIn") or []
            if isinstance(entry, dict)
        ],
        "assigneeName": mark.get("assigneeName"),
        "dueOn": mark.get("dueOn"),
        "onCurrentRevision": mark.get("onCurrentRevision", True),
        "createdByName": mark.get("createdByName"),
        "createdAt": mark.get("createdAt"),
        "replies": [
            {key: reply.get(key) for key in ("authorKind", "body", "createdByName")}
            for reply in mark.get("replies") or []
            if isinstance(reply, dict)
        ],
    }


def _shelf(document: dict[str, Any]) -> str:
    if document.get("projectId"):
        return "project"
    collection = str(document.get("collectionName") or "")
    personal = collection.startswith((SESSION_COLLECTION_PREFIX, PERSONAL_SHELF_COLLECTION_PREFIX))
    return "session" if personal else "office"


def marks_listing(document_id: str, listed: dict[str, Any], document: dict[str, Any]) -> dict[str, Any]:
    marks = [listed_mark(mark) for mark in listed.get("annotations") or [] if isinstance(mark, dict)]
    return {
        "documentId": document_id,
        "annotations": marks,
        "documentName": document.get("filename"),
        "documentProjectId": document.get("projectId"),
        "documentShelf": _shelf(document),
    }


async def fetch_listing(document_id: str) -> dict[str, Any]:
    from agent.tools.workspace.client import WorkspaceError
    from agent.tools.workspace.register import read_operation_result

    named = {"params": {"id": document_id}}
    try:
        listed = await read_operation_result(*merged_call(ANNOTATION_LIST, named))
        if listed is None:
            raise Refused(NO_ENVELOPE, "no_envelope")
        if listed.is_error:
            raise _door_refusal(listed.text, listed.problem)
        document = await read_operation_result(DOCUMENT_GET, named)
        if document is not None and document.is_error:
            raise _door_refusal(document.text, document.problem)
    except WorkspaceError as exc:
        raise CanvasRequestError("the document could not be reached", status=None) from exc
    row = document.structured.get("document") if document and isinstance(document.structured, dict) else None
    return marks_listing(document_id, listed.structured or {}, row if isinstance(row, dict) else {})


async def list_marks(target: Target) -> dict[str, Any]:
    if not target.document_id:
        raise Refused(NO_DOCUMENT, "no_document_subject")
    try:
        return await fetch_listing(target.document_id)
    except CanvasRequestError as exc:
        raise refusal_for(exc, "list") from exc


async def call(payload: dict[str, Any], target: Target, signed: SignedEnvelope) -> dict[str, Any]:
    body = _with_answer({**payload, **target.body()})
    try:
        return await asyncio.to_thread(post_canvas, body, signed)
    except CanvasRequestError as exc:
        raise refusal_for(exc, str(payload.get("op"))) from exc


def observe(step: str, request: dict[str, Any], outcome: dict[str, Any]) -> None:
    add_trace_tag(FEATURE_TAG)
    emit_step_span(f"canvas.{step}", request, outcome)


_SHELVES = frozenset({"project", "office", "session"})


def document_of(body: dict[str, Any], target: Target) -> dict[str, str]:
    name = body.get("documentName") or target.file_name or "Dokument"
    document = {"id": str(body.get("documentId") or target.document_id or ""), "name": str(name)}
    shelf = body.get("documentShelf")
    if shelf in _SHELVES:
        document["shelf"] = shelf
    project_id = body.get("documentProjectId")
    if shelf == "project" and isinstance(project_id, str) and project_id:
        document["project_id"] = project_id
    return document

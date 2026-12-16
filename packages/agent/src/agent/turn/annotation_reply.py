from __future__ import annotations

import asyncio
import contextvars
import logging
import re
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common.bff_http import SignedEnvelope
from agent.common.merged_routes import as_merged_call
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import UserMessage
from agent.observability.langfuse_scores import emit_scores
from agent.observability.langfuse_scores import thread_reply_scores
from agent.observability.langfuse_trace_attributes import record_trace_metadata
from agent.tools.canvas.marks import MAX_BODY
from agent.tools.canvas.policy import shared_write_refusal
from agent.tools.canvas.target import is_uuid
from agent.tools.workspace.client import CALL_OPERATION
from agent.tools.workspace.client import WorkspaceError
from agent.tools.workspace.client import call_tool_result
from agent.turn.payload import thread_reply_requested

logger = logging.getLogger(__name__)

THREAD_REPLY_METADATA_KEY = "thread_reply"

REPLY_OPERATION = "annotation-reply-create"

MAX_REPLY_CHARS = MAX_BODY


@dataclass
class ThreadReply:
    annotation_id: str
    document_id: str | None = None
    posted: set[str] = field(default_factory=set)
    settled: bool = False
    refusal: str | None = None

    @classmethod
    def requested_by(cls, message: UserMessage) -> ThreadReply | None:
        if not thread_reply_requested(message):
            return None
        region = message.focus_region
        assert region is not None and region.annotation_id  # thread_reply_requested says so
        return cls(annotation_id=region.annotation_id, document_id=message.focus_document_id or None)

    @property
    def answered(self) -> bool:
        return self.annotation_id.strip().lower() in self.posted


_thread_reply: contextvars.ContextVar[ThreadReply | None] = contextvars.ContextVar("thread_reply", default=None)


def bind_thread_reply(record: ThreadReply | None) -> contextvars.Token:
    return _thread_reply.set(record)


def reset_thread_reply(token: contextvars.Token) -> None:
    _thread_reply.reset(token)


def current_thread_reply() -> ThreadReply | None:
    return _thread_reply.get()


def note_thread_post(annotation_id: str | None) -> None:
    record = _thread_reply.get()
    if record is not None and annotation_id:
        record.posted.add(annotation_id.strip().lower())


def settle_thread_reply() -> None:
    record = _thread_reply.get()
    if record is None:
        return
    try:
        record.refusal = shared_write_refusal()
    except Exception:  # noqa: BLE001 - a verdict that cannot be read is a no
        logger.warning("The thread reply's shared-write verdict could not be read", exc_info=True)
        record.refusal = "unreadable"
    record.settled = True
    verdict = "replied" if record.answered else "skipped" if record.refusal is None else "skipped_withheld"
    record_trace_metadata(**{THREAD_REPLY_METADATA_KEY: verdict})
    emit_scores(thread_reply_scores(verdict), writer="thread-reply")


_CARD_REF = re.compile(r"\[\[(?:card:\d+|callout)\]\]")
_CITATION = re.compile(r"[ \t]*\[\^?\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]")
_SPACE_BEFORE_PUNCTUATION = re.compile(r"[ \t]+([.,;:!?])")
_BLANK_LINES = re.compile(r"\n{3,}")


def thread_text(text: str) -> str:
    cleaned = _CITATION.sub("", _CARD_REF.sub("", text or ""))
    cleaned = _SPACE_BEFORE_PUNCTUATION.sub(r"\1", cleaned)
    lines = [line.rstrip() for line in cleaned.replace("\r\n", "\n").split("\n")]
    cleaned = _BLANK_LINES.sub("\n\n", "\n".join(lines)).strip()
    if len(cleaned) <= MAX_REPLY_CHARS:
        return cleaned
    return cleaned[: MAX_REPLY_CHARS - 1].rstrip() + "…"


def fallback_reply_request(
    record: ThreadReply | None, finished: RunFinishedBody, *, answer_message_id: str
) -> dict[str, Any] | None:
    if record is None or finished.outcome != "answered" or record.answered:
        return None
    if not record.settled or record.refusal is not None:
        return None
    if not is_uuid(record.annotation_id) or not record.document_id or not is_uuid(record.document_id):
        return None
    body = thread_text(finished.result.text)
    if not body:
        return None
    return as_merged_call(
        {
            "name": REPLY_OPERATION,
            "input": {
                "params": {"id": record.document_id.strip(), "annotationId": record.annotation_id.strip()},
                "body": {"body": body},
                "idempotencyKey": f"{answer_message_id}:thread-reply",
            },
        }
    )


async def post_fallback_reply(
    record: ThreadReply | None,
    finished: RunFinishedBody,
    *,
    answer_message_id: str,
    envelope: SignedEnvelope | None,
) -> bool:
    request = fallback_reply_request(record, finished, answer_message_id=answer_message_id)
    if request is None:
        if record is not None and finished.outcome == "answered" and not record.answered:
            logger.info(
                "Thread question on %s left unanswered in the thread (settled=%s, refused=%s)",
                record.annotation_id,
                record.settled,
                record.refusal is not None,
            )
        return False
    annotation_id = request["input"]["params"]["annotationId"]
    if envelope is None:
        logger.warning("Cannot answer the thread of %s: the turn has no signed envelope", annotation_id)
        return False
    try:
        result = await asyncio.to_thread(
            call_tool_result, CALL_OPERATION, request, envelope, answer_message_id=answer_message_id
        )
    except WorkspaceError as exc:
        logger.warning("Answering the thread of %s failed (%s): %s", annotation_id, exc.status, exc)
        return False
    except Exception:  # noqa: BLE001 - the answer is out and persisted; the thread is best effort
        logger.warning("Answering the thread of %s failed", annotation_id, exc_info=True)
        return False
    if result.is_error:
        logger.warning("Answering the thread of %s was refused: %s", annotation_id, result.text)
        return False
    logger.info("Posted the turn's answer into the thread of %s: the model had not", annotation_id)
    return True

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass

from agent.common.answer_envelope import ENVELOPE_VERSION
from agent.common.answer_envelope import TOPIC_MAX_CHARS
from agent.common.answer_envelope import VERDICT_VALUE_MAX_CHARS
from agent.common.answer_envelope import WORK_ITEMS_MAX
from agent.common.answer_envelope import WORK_REF_MAX_CHARS
from agent.common.answer_envelope import WORK_TEXT_MAX_CHARS
from agent.common.answer_envelope import AnswerMeta
from agent.common.answer_envelope import AnswerMetaReference
from agent.common.answer_envelope import AnswerMetaVerdict
from agent.common.answer_envelope import AnswerMetaWorkItem
from agent.common.provenance import normalize_document_name
from agent.common.turn_notices import VERDICT_DROP_AGENT_AUTHORED
from agent.common.turn_notices import VERDICT_DROP_LOOKUP_FOUND_NOTHING
from agent.common.turn_notices import VERDICT_DROP_UNREFERENCED_WITH_AGENT_SOURCE
from agent.common.turn_notices import emit_anatomy_dropped
from agent.common.turn_notices import emit_verdict_dropped

logger = logging.getLogger(__name__)

_MIN_MATCHABLE_NAME_CHARS = 4


@dataclass(frozen=True)
class GateContext:
    agent_authored_documents: frozenset[str] = frozenset()
    record: bool = True
    lookup_found_nothing: bool = False

    def anatomy_dropped(self, *, field: str, reason: str) -> None:
        if self.record:
            emit_anatomy_dropped(field=field, reason=reason)

    def verdict_dropped(self, *, reason: str) -> None:
        if self.record:
            emit_verdict_dropped(reason=reason)


def _gate_topic(meta: AnswerMeta, ctx: GateContext) -> str | None:
    if meta.topic is None:
        return None
    topic = meta.topic.strip()
    if not topic:
        return None
    if len(topic) > TOPIC_MAX_CHARS:
        logger.info(
            "answer_meta topic gated out: %d chars exceeds %d — a heading, not a nominal title",
            len(topic),
            TOPIC_MAX_CHARS,
        )
        ctx.anatomy_dropped(field="topic", reason="too_long")
        return None
    return topic


def _gate_kind(meta: AnswerMeta, ctx: GateContext) -> str | None:
    return meta.kind


def _verdict_drop_reason(verdict: AnswerMetaVerdict, ctx: GateContext) -> str | None:
    if ctx.lookup_found_nothing:
        return VERDICT_DROP_LOOKUP_FOUND_NOTHING
    if _names_agent_authored_document(verdict.reference, ctx):
        return VERDICT_DROP_AGENT_AUTHORED
    if verdict.reference is None and ctx.agent_authored_documents:
        return VERDICT_DROP_UNREFERENCED_WITH_AGENT_SOURCE
    return None


def _names_agent_authored_document(reference: AnswerMetaReference | None, ctx: GateContext) -> bool:
    if reference is None or not ctx.agent_authored_documents:
        return False
    named = normalize_document_name(reference.document)
    if len(named) < _MIN_MATCHABLE_NAME_CHARS:
        return False
    return any(name in named or named in name for name in ctx.agent_authored_documents)


def _gate_verdict(meta: AnswerMeta, ctx: GateContext) -> dict | None:
    if meta.verdict is None:
        return None
    if meta.kind is not None and meta.kind != "ruling":
        logger.info("answer_meta verdict gated out: kind %s is not ruling", meta.kind)
        return None
    value = meta.verdict.value.strip()
    subject = meta.verdict.subject.strip()
    if not value or not subject or len(value) > VERDICT_VALUE_MAX_CHARS:
        logger.info(
            "answer_meta verdict gated out: value length %d exceeds %d (or a field is blank)",
            len(value),
            VERDICT_VALUE_MAX_CHARS,
        )
        return None
    drop = _verdict_drop_reason(meta.verdict, ctx)
    if drop is not None:
        logger.info(
            "answer_meta verdict gated out (%s): Fundstelle %r against %d agent-authored document(s) — "
            "an approved office document is evidence of what the office decided, never of what the OIB requires",
            drop,
            meta.verdict.reference.document if meta.verdict.reference else None,
            len(ctx.agent_authored_documents),
        )
        ctx.verdict_dropped(reason=drop)
        return None
    verdict: dict = {"value": value, "subject": subject}
    if meta.verdict.reference is not None:
        verdict["reference"] = meta.verdict.reference.model_dump(exclude_none=True)
    return verdict


def _work_item_payload(item: AnswerMetaWorkItem) -> dict | None:
    text = item.text.strip()
    if not text or len(text) > WORK_TEXT_MAX_CHARS:
        return None
    payload: dict = {"text": text}
    ref = (item.ref or "").strip()
    if ref and len(ref) <= WORK_REF_MAX_CHARS:
        payload["ref"] = ref
    return payload


def _gate_work(meta: AnswerMeta, ctx: GateContext) -> dict | None:
    if meta.work is None:
        return None
    if meta.kind != "work":
        logger.info("answer_meta work gated out: kind %s is not work", meta.kind)
        ctx.anatomy_dropped(field="work", reason="not_work_kind")
        return None
    items = meta.work.proposed or []
    proposed = [payload for item in items if (payload := _work_item_payload(item)) is not None][:WORK_ITEMS_MAX]
    if len(proposed) < len(items):
        ctx.anatomy_dropped(field="work", reason="lines_dropped")
    return {"proposed": proposed} if proposed else None


@dataclass(frozen=True)
class AnatomyField:
    name: str
    gate: Callable[[AnswerMeta, GateContext], object | None]


ANATOMY_FIELDS: tuple[AnatomyField, ...] = (
    AnatomyField("kind", _gate_kind),
    AnatomyField("verdict", _gate_verdict),
    AnatomyField("topic", _gate_topic),
    AnatomyField("work", _gate_work),
)


def gate_answer_meta(
    meta: AnswerMeta,
    *,
    agent_authored_documents: frozenset[str] = frozenset(),
    record: bool = True,
    lookup_found_nothing: bool = False,
) -> dict | None:
    ctx = GateContext(
        agent_authored_documents=agent_authored_documents,
        record=record,
        lookup_found_nothing=lookup_found_nothing,
    )
    payload: dict = {}
    for field in ANATOMY_FIELDS:
        survived = field.gate(meta, ctx)
        if survived is not None:
            payload[field.name] = survived
    if not payload:
        return None
    return {"v": ENVELOPE_VERSION, **payload}

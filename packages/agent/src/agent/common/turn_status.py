from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from contextvars import Token
from typing import Any

from langgraph.config import get_stream_writer

from agent.common.wire_steps import Channel
from agent.common.wire_steps import Scalar
from agent.common.wire_steps import StatusStep
from agent.common.wire_steps import Step
from agent.common.wire_v2 import EventBody
from agent.common.wire_v2 import StepFinishedBody
from agent.common.wire_v2 import StepStartedBody

logger = logging.getLogger(__name__)


def emit(body: EventBody) -> None:
    try:
        writer = get_stream_writer()
    except RuntimeError, KeyError:  # no graph run: outside any runnable, or in a runnable outside a graph
        return
    writer(body)


_subagent: ContextVar[str | None] = ContextVar("subagent", default=None)

SUBAGENT_STEP_KINDS = frozenset({"action", "look", "sources"})


@contextmanager
def subagent_scope(run_id: str) -> Iterator[None]:
    token = _subagent.set(run_id)
    try:
        yield
    finally:
        _subagent.reset(token)


def current_subagent() -> str | None:
    return _subagent.get()


def emit_step(step: Step, *, started: bool = False) -> None:
    run_id = _subagent.get()
    if run_id is not None:
        if step.kind not in SUBAGENT_STEP_KINDS:
            return
        step = step.model_copy(update={"subagent_run_id": run_id})
    emit(StepStartedBody(step=step) if started else StepFinishedBody(step=step))


_retrieval_round: ContextVar[int | None] = ContextVar("retrieval_round", default=None)


def current_retrieval_round() -> int | None:
    return _retrieval_round.get()


def stamp_retrieval_round(round_index: int) -> None:
    _retrieval_round.set(round_index)


@contextmanager
def retrieval_round_scope(round_index: int | None) -> Iterator[None]:
    token = _retrieval_round.set(round_index)
    try:
        yield
    finally:
        _retrieval_round.reset(token)


_lane_tool: ContextVar[str | None] = ContextVar("lane_tool", default=None)


def current_lane_tool() -> str | None:
    return _lane_tool.get()


@contextmanager
def lane_tool_scope(tool: str | None) -> Iterator[None]:
    token = _lane_tool.set((tool or "").strip() or None)
    try:
        yield
    finally:
        _lane_tool.reset(token)


_lane_captured_hits: ContextVar[list[dict[str, Any]] | None] = ContextVar("lane_captured_hits", default=None)


def begin_lane_capture() -> Token:
    return _lane_captured_hits.set([])


def end_lane_capture(token: Token) -> None:
    _lane_captured_hits.reset(token)


def record_lane_hit(
    name: str,
    *,
    title: str | None = None,
    detail: str | None = None,
    shelf: str | None = None,
    connector_id: str | None = None,
) -> None:
    try:
        log = _lane_captured_hits.get()
        clean = (name or "").strip()
        if log is None or not clean:
            return
        entry: dict[str, Any] = {"round": current_retrieval_round(), "name": clean}
        tool = current_lane_tool()
        if tool:
            entry["tool"] = tool
        if title and title.strip():
            entry["title"] = title.strip()
        if detail and detail.strip():
            entry["detail"] = detail.strip()
        if shelf and shelf.strip():
            entry["shelf"] = shelf.strip()
        if connector_id:
            entry["connector_id"] = connector_id
        log.append(entry)
    except Exception:  # noqa: BLE001 — capture must never take a turn down
        logger.debug("Lane hit not captured", exc_info=True)


def get_lane_captures() -> list[dict[str, Any]]:
    return list(_lane_captured_hits.get() or [])


STATUS_STEP_PREFIX = "status:"


CHANNEL_LIVE: Channel = "live"


CHANNEL_TECHNICAL: Channel = "technical"


MAX_QUERY_CHARS = 32


MAX_REASON_CHARS = 160


def clip(text: str, limit: int) -> str:
    text = " ".join(str(text).split())
    if len(text) <= limit:
        return text
    room = max(1, limit - 1)
    cut = text[:room]
    if not text[room].isspace():
        word_end = cut.rfind(" ")
        if word_end >= room // 2:
            cut = cut[:word_end]
    return cut.rstrip(" ,;:–-") + "…"


def status_step(
    slot: str,
    key: str | None = None,
    *,
    values: dict[str, Any] | None = None,
    channel: Channel = CHANNEL_LIVE,
    **detail: Scalar | list[str] | None,
) -> StatusStep:
    clean = {name: str(value).strip() for name, value in (values or {}).items() if value is not None}
    return StatusStep(
        id=f"{STATUS_STEP_PREFIX}{slot}",
        slot=slot,
        key=key,
        values={name: text for name, text in clean.items() if text},
        channel=channel,
        detail={name: value for name, value in detail.items() if value is not None},
    )


def emit_status(
    slot: str,
    key: str | None = None,
    *,
    values: dict[str, Any] | None = None,
    channel: Channel = CHANNEL_LIVE,
    **detail: Scalar | list[str] | None,
) -> None:
    emit_step(status_step(slot, key, values=values, channel=channel, **detail))


def emit_technical(slot: str, **detail: Scalar | list[str] | None) -> None:
    emit_status(slot, channel=CHANNEL_TECHNICAL, **detail)

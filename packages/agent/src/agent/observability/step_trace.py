from __future__ import annotations

import json
import logging
import time
from collections.abc import Iterator
from collections.abc import Mapping
from contextlib import contextmanager
from typing import Any

from agent.observability import direct_trace
from agent.observability.direct_trace import OBSERVATION_METADATA_PREFIX
from agent.observability.langfuse_trace_attributes import METADATA_PREFIX
from agent.observability.trace_context import OBSERVATION_LEVEL_ATTRIBUTE
from agent.observability.trace_context import OBSERVATION_STATUS_MESSAGE_ATTRIBUTE
from agent.observability.trace_context import OBSERVATION_TYPE_ATTRIBUTE

logger = logging.getLogger(__name__)


class StepRecorder:
    __slots__ = ("_prefix", "_span", "said")

    def __init__(self, span: Any | None, prefix: str) -> None:
        self._span = span
        self._prefix = prefix
        self.said = False

    def outcome(self, outcome: str, *, level: str | None = None, message: str | None = None) -> None:
        self.said = True
        if self._span is None:
            return
        try:
            self._span.set_attributes({f"{self._prefix}outcome": outcome})
            if level:
                self._span.set_attributes({OBSERVATION_LEVEL_ATTRIBUTE: level})
            if message:
                self._span.set_attributes({OBSERVATION_STATUS_MESSAGE_ATTRIBUTE: message[:500]})
        except Exception:
            logger.debug("step_trace: could not record a step's outcome", exc_info=True)

    def recorded(self, *, input: Mapping[str, Any] | None = None, output: Mapping[str, Any] | None = None) -> None:
        if self._span is None:
            return
        try:
            attributes = {
                attribute: direct_trace._clip(json.dumps(dict(value), ensure_ascii=False, default=str))
                for attribute, value in ((direct_trace.INPUT_ATTRIBUTE, input), (direct_trace.OUTPUT_ATTRIBUTE, output))
                if value is not None
            }
            self._span.set_attributes(attributes)
        except Exception:
            logger.debug("step_trace: could not record a step's input or output", exc_info=True)

    def noted(self, metadata: Mapping[str, str | int | float | bool]) -> None:
        if self._span is None:
            return
        try:
            self._span.set_attributes({f"{self._prefix}{key}": value for key, value in metadata.items()})
        except Exception:
            logger.debug("step_trace: could not record a step's metadata", exc_info=True)

    def took(self, started: float) -> None:
        if self._span is None:
            return
        try:
            self._span.set_attributes({f"{self._prefix}duration_ms": int((time.monotonic() - started) * 1000)})
        except Exception:
            logger.debug("step_trace: could not record a step's duration", exc_info=True)


def _start(name: str, trace_name: str, metadata: Mapping[str, Any] | None) -> tuple[Any | None, str]:
    tracer = direct_trace._current_tracer()
    if tracer is None:
        return None, METADATA_PREFIX
    from opentelemetry.trace import SpanKind

    context, nested = direct_trace._open_parent()
    prefix = OBSERVATION_METADATA_PREFIX if nested else METADATA_PREFIX
    scalars = {key: value for key, value in (metadata or {}).items() if isinstance(value, str | int | float | bool)}
    attributes: dict[str, Any] = {
        OBSERVATION_TYPE_ATTRIBUTE: "span",
        **{f"{prefix}{key}": value for key, value in scalars.items()},
    }
    if not nested:
        identity = direct_trace._identity_attributes(None, None)
        attributes.update(direct_trace._root_attributes(trace_name, metadata, identity))
    return tracer.start_span(name, context=context, kind=SpanKind.INTERNAL, attributes=attributes), prefix


def _started(name: str, trace_name: str, metadata: Mapping[str, Any] | None) -> tuple[Any | None, str]:
    try:
        return _start(name, trace_name, metadata)
    except Exception:
        logger.debug("step_trace: could not start a step span", exc_info=True)
        return None, METADATA_PREFIX


@contextmanager
def observed_step(name: str, *, trace_name: str, metadata: Mapping[str, Any] | None = None) -> Iterator[StepRecorder]:
    started = time.monotonic()
    span, prefix = _started(name, trace_name, metadata)
    recorder = StepRecorder(span, prefix)
    token = direct_trace._parent_span.set(span) if span is not None else None
    failure: BaseException | None = None
    try:
        yield recorder
    except BaseException as exc:
        failure = exc
        raise
    finally:
        if token is not None:
            direct_trace._parent_span.reset(token)
        recorder.took(started)
        direct_trace._end_span(span, None if recorder.said else failure)

from __future__ import annotations

import json
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

DECISION_SPAN_PREFIX = "decide."
DECISION_TRACE_NAME = "decision"


def decision_observation(
    *,
    questions: Sequence[str],
    states: int,
    answers: Sequence[Mapping[str, Any]] = (),
    model: str | None = None,
    latency_ms: int | None = None,
    input_tokens: int = 0,
    output_tokens: int = 0,
    cost_usd: float | None = None,
    decided: int | None = None,
    skipped: str | None = None,
    detail: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    body_in: dict[str, Any] = {"questions": list(questions), "states": states}
    body_out: dict[str, Any] = {"decided": states if decided is None else decided}
    if skipped:
        body_out["skipped"] = skipped
    if detail:
        body_out["detail"] = detail
    if answers:
        body_out["answers"] = [dict(answer) for answer in answers]
    if model:
        body_out["model"] = model
    if latency_ms is not None:
        body_out["latency_ms"] = latency_ms
    if input_tokens or output_tokens or cost_usd is not None:
        usage: dict[str, Any] = {
            "prompt_tokens": input_tokens,
            "completion_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
        }
        if cost_usd is not None:
            usage["cost"] = cost_usd
        body_out["usage"] = usage
    return body_in, body_out


def turn_is_open() -> bool:
    try:
        from nat.plugin_api import ContextState

        state = ContextState.get()
        holder = getattr(state, "_event_stream", None)
        stream = holder.get() if holder is not None else state.event_stream.get()
    except Exception:  # noqa: BLE001 - no agent runtime, no turn
        return False
    if stream is None or getattr(stream, "_closed", False) or getattr(stream, "_disposed", False):
        return False
    return bool(getattr(stream, "_observers", None))


def emit_decision_span(slot: str, body_in: dict[str, Any], body_out: dict[str, Any]) -> None:
    from agent.observability.turn_phases import now

    name = f"{DECISION_SPAN_PREFIX}{slot}"
    latency_ms = body_out.get("latency_ms")
    ended = now()
    started = ended - latency_ms / 1000 if isinstance(latency_ms, int | float) and latency_ms >= 0 else None
    if turn_is_open():
        from agent.observability.retrieval_trace import emit_step_span

        emit_step_span(name, body_in, body_out, started_at=started, ended_at=ended if started is not None else None)
        return
    from agent.observability import direct_trace

    direct_trace.record_generation(
        name,
        body_in,
        body_out,
        feature=DECISION_TRACE_NAME,
        attributes=_usage_attributes(body_out),
        metadata={"slot": slot},
        started_at=started,
        ended_at=ended if started is not None else None,
    )


def _usage_attributes(body_out: Mapping[str, Any]) -> dict[str, Any]:
    from agent.observability.usage_details import usage_observation_attributes

    decided = _usage_of(body_out)
    if decided is None:
        return {}
    return usage_observation_attributes(
        prompt_tokens=decided["prompt_tokens"],
        completion_tokens=decided["completion_tokens"],
        total_tokens=decided["total_tokens"],
        cost_usd=decided["cost_usd"],
        model=decided["model"],
    )


def is_decision_span(name: str | None) -> bool:
    return bool(name) and str(name).startswith(DECISION_SPAN_PREFIX)


def decision_usage(attributes: Mapping[str, Any]) -> dict[str, Any] | None:
    raw = next((value for key, value in attributes.items() if key.endswith("output.value")), None)
    if not isinstance(raw, str):
        return None
    try:
        body = json.loads(raw)
    except ValueError:
        return None
    return _usage_of(body) if isinstance(body, Mapping) else None


def _usage_of(body: Mapping[str, Any]) -> dict[str, Any] | None:
    usage = body.get("usage")
    if not isinstance(usage, Mapping):
        return None
    cost = usage.get("cost")
    return {
        "prompt_tokens": int(usage.get("prompt_tokens") or 0),
        "completion_tokens": int(usage.get("completion_tokens") or 0),
        "total_tokens": int(usage.get("total_tokens") or 0),
        "cost_usd": cost if isinstance(cost, int | float) and not isinstance(cost, bool) else None,
        "model": body.get("model") if isinstance(body.get("model"), str) else None,
    }

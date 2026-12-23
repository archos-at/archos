from __future__ import annotations

import contextlib
import contextvars
from collections.abc import Iterator
from dataclasses import dataclass
from dataclasses import replace
from typing import Any
from typing import Literal

from pydantic import BaseModel
from pydantic import ConfigDict

from agent.common.claim_judge import JUDGE_TIMEOUT_S
from agent.common.claim_judge import Check
from agent.common.claim_judge import Unavailable
from agent.common.claim_judge import finding_kind
from agent.common.wire_confidence import ConfidenceCheck
from agent.common.wire_v2 import CappedReason
from agent.core.answer_check import PendingCheck
from agent.core.markers import CONFIDENCE_RULE_VERSION
from agent.core.markers import OPEN_POINT_GATE
from agent.core.markers import Gate
from agent.core.markers import held_to
from agent.observability.langfuse_scores import RuntimeScore
from agent.observability.langfuse_scores import answer_check_scores
from agent.observability.langfuse_scores import answer_check_unavailable_scores
from agent.observability.langfuse_scores import emit_scores
from agent.stages.durable_frame import schedule_durable_frame
from agent.stages.registry import register_stage
from agent.stages.spec import GateDecision
from agent.stages.spec import StageContext
from agent.stages.spec import StageSpec
from agent.stages.spec import TurnFacts

CONFIDENCE_STAGE_ID = "confidence"
_ANSWER_WRITER = "piloti"


@dataclass(frozen=True)
class DeferredCheck:
    pending: PendingCheck
    trace_id: str | None = None


class ConfidenceStagePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answer_confidence: Literal["low", "medium", "high"] | None = None
    answer_confidence_capped_reason: CappedReason | None = None
    answer_confidence_version: Literal[1, 2] | None = None
    confidence_check: ConfidenceCheck


_slot: contextvars.ContextVar[list[DeferredCheck] | None] = contextvars.ContextVar("_confidence_slot", default=None)


@contextlib.contextmanager
def confidence_slot() -> Iterator[list[DeferredCheck]]:
    holder: list[DeferredCheck] = []
    token = _slot.set(holder)
    try:
        yield holder
    finally:
        with contextlib.suppress(ValueError):
            _slot.reset(token)


def hand_over_check(pending: PendingCheck, gates: tuple[Gate, ...]) -> bool:
    holder = _slot.get()
    if holder is None:
        return False
    from agent.observability.turn_trace import current_trace_id_hex

    holder[:] = [DeferredCheck(replace(pending, gates=gates), current_trace_id_hex())]
    return True


def _surfaced(check: Check, settled_gates: tuple[Gate, ...]) -> dict[str, Any]:
    if check.level is None and not settled_gates:
        return {}
    gates = (*settled_gates, OPEN_POINT_GATE) if check.open_points else settled_gates
    level, capped = held_to(check.level or "high", gates)
    return {
        "answer_confidence": level,
        "answer_confidence_capped_reason": capped,
        "answer_confidence_version": CONFIDENCE_RULE_VERSION,
    }


async def judge_answer(deferred: DeferredCheck) -> dict[str, Any]:
    pending = deferred.pending
    result = await pending.judge(pending.evidence) if pending.judge is not None else Unavailable("no_judge")
    if isinstance(result, Unavailable):
        unavailable = result.to_wire()
        emit_scores(answer_check_unavailable_scores(unavailable), writer=_ANSWER_WRITER, trace_id=deferred.trace_id)
        check = {"status": "unavailable", "unavailable_reason": unavailable}
        return ConfidenceStagePayload.model_validate({"confidence_check": check}).model_dump(
            mode="json", exclude_defaults=True
        )
    kinds = [(finding_kind(f), f.statement) for f in result.findings]
    emit_scores(
        answer_check_scores(result.level, result.open_points, kinds), writer=_ANSWER_WRITER, trace_id=deferred.trace_id
    )
    payload = {
        **_surfaced(result, pending.gates),
        "confidence_check": {
            "status": "judged",
            "level": result.level,
            "findings": [f.to_wire() for f in result.findings],
            "sources_checked": result.sources_checked,
        },
    }
    return ConfidenceStagePayload.model_validate(payload).model_dump(mode="json", exclude_defaults=True)


def _gate(facts: TurnFacts) -> GateDecision:
    if facts.confidence is None:
        return GateDecision.skip("not_graded")
    if facts.run_id or facts.routing_decision in ("deep", "error"):
        return GateDecision.skip("no_answer")
    return GateDecision.proceed()


async def _handler(ctx: StageContext) -> dict[str, Any]:
    facts = ctx.facts
    payload = await judge_answer(facts.confidence)
    level = payload.get("answer_confidence")
    if level:
        capped = payload.get("answer_confidence_capped_reason") or "none"
        scores = [RuntimeScore("answer-confidence", level), RuntimeScore("confidence-capped", capped)]
        emit_scores(scores, writer="chat", trace_id=facts.confidence.trace_id)
    schedule_durable_frame(facts, CONFIDENCE_STAGE_ID, payload)
    return payload


CONFIDENCE = register_stage(
    StageSpec(
        id=CONFIDENCE_STAGE_ID,
        agent_group=None,
        flag_slug=None,
        timeout_s=JUDGE_TIMEOUT_S + 8.0,
        gate=_gate,
        handler=_handler,
        payload_model=ConfidenceStagePayload,
        delivery="frame",
        max_output_tokens=None,
    )
)

from __future__ import annotations

import asyncio

import pytest
from agent_testing.claim_judge_stub import failing_judge
from agent_testing.claim_judge_stub import stub_judge

from agent.common.claim_judge import Evidence
from agent.common.claim_judge import Passage
from agent.common.wire_v2 import StageValue
from agent.core.answer_check import PendingCheck
from agent.core.markers import inline_gates
from agent.stages import confidence_check
from agent.stages import delivery
from agent.stages import runner
from agent.stages.confidence_check import CONFIDENCE_STAGE_ID
from agent.stages.confidence_check import DeferredCheck
from agent.stages.confidence_check import confidence_slot
from agent.stages.confidence_check import hand_over_check
from agent.stages.spec import TurnFacts

EVIDENCE = Evidence(
    question="Wie hoch?",
    answer="Mindestens 2,50 m [1].",
    passages=[Passage("[1] oib-rl_3.pdf, p.7", "Die lichte Raumhöhe muss mindestens 2,50 m betragen.", cited=True)],
)


@pytest.fixture(autouse=True)
def _fresh_runner(monkeypatch):
    runner._claimed_keys.clear()
    monkeypatch.setattr(confidence_check, "emit_scores", lambda *_a, **_k: 0)
    yield
    runner._claimed_keys.clear()


@pytest.fixture
def frames(monkeypatch):
    seen: list[tuple[str, str, StageValue]] = []

    async def sink(conversation_id: str, turn_id: str, value: StageValue) -> bool:
        seen.append((conversation_id, turn_id, value))
        return True

    monkeypatch.setattr(delivery, "_sink", sink)
    return seen


@pytest.fixture
def durable(monkeypatch):
    writes: list[tuple[str, dict]] = []
    monkeypatch.setattr(
        confidence_check, "schedule_durable_frame", lambda facts, stage, payload: writes.append((stage, payload))
    )
    return writes


def _facts(check: DeferredCheck | None, **overrides) -> TurnFacts:
    base = {
        "conversation_id": "conv_1",
        "ws_parent_id": "msg_1755600000000_3",
        "organization_id": "org_1",
        "enabled_stages": frozenset(),
        "confidence": check,
    }
    return TurnFacts(**{**base, **overrides})


def _deferred(judge, **gates) -> DeferredCheck:
    gate = inline_gates(
        quotes_verified=gates.get("quotes_verified", True),
        citation_grounded=gates.get("citation_grounded", True),
        law_unsettled=gates.get("law_unsettled", False),
    )
    return DeferredCheck(PendingCheck(EVIDENCE, judge, gate))


async def _confidence_outcome(facts: TurnFacts):
    tasks = runner.schedule_post_answer_stages(facts, llms={})
    outcomes = {outcome.stage_id: outcome for outcome in await asyncio.gather(*tasks)}
    return outcomes[CONFIDENCE_STAGE_ID]


async def test_the_level_arrives_as_a_confidence_stage_frame_with_no_flag_and_no_stage_model(frames, durable):
    outcome = await _confidence_outcome(_facts(_deferred(stub_judge("high"))))

    assert outcome.status == "ready"
    [(conversation, turn, value)] = [frame for frame in frames if frame[2].stage == "confidence"]
    assert (conversation, turn) == ("conv_1", "msg_1755600000000_3")
    assert value.status == "ready" and value.payload["answer_confidence"] == "high"
    assert value.payload["confidence_check"]["status"] == "judged"
    assert [(stage, payload["answer_confidence"]) for stage, payload in durable] == [("confidence", "high")]


async def test_the_stage_never_lifts_the_level_above_the_ceiling_settled_with_the_answer(frames, durable):
    await _confidence_outcome(_facts(_deferred(stub_judge("high"), law_unsettled=True)))

    [value] = [frame[2] for frame in frames if frame[2].stage == "confidence"]
    assert value.payload["answer_confidence"] == "medium"
    assert value.payload["answer_confidence_capped_reason"] == "law_unsettled"


async def test_an_unavailable_judge_lands_as_no_level_never_a_guess(frames, durable):
    await _confidence_outcome(_facts(_deferred(failing_judge())))

    [value] = [frame[2] for frame in frames if frame[2].stage == "confidence"]
    assert "answer_confidence" not in value.payload
    assert value.payload["confidence_check"]["status"] == "unavailable"


async def test_an_answer_with_no_check_runs_no_stage(frames, durable):
    outcome = await _confidence_outcome(_facts(None))

    assert outcome.status == "skipped" and outcome.reason == "not_graded"
    assert [frame for frame in frames if frame[2].stage == "confidence"] == [] and durable == []


async def test_a_turn_that_ended_in_an_error_runs_no_stage(frames, durable):
    outcome = await _confidence_outcome(_facts(_deferred(stub_judge("high")), routing_decision="error"))

    assert outcome.status == "skipped" and outcome.reason == "no_answer"


def test_the_check_is_handed_over_only_inside_a_turn_slot():
    pending = PendingCheck(EVIDENCE, stub_judge("high"))

    assert hand_over_check(pending, ()) is False
    with confidence_slot() as handed_over:
        assert hand_over_check(pending, inline_gates(quotes_verified=True, citation_grounded=True, law_unsettled=True))
    [deferred] = handed_over
    assert deferred.pending.evidence is EVIDENCE and deferred.pending.gates == (("medium", "law_unsettled"),)

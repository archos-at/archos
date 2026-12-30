from __future__ import annotations

import pytest

from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import TurnResult
from agent_host.turn_outcome_notice import turn_outcome_report

TURN = "11111111-1111-4111-8111-111111111111"


@pytest.mark.parametrize(
    ("route", "outcome", "reason"),
    [("shallow", "answered", None), ("error", "failed", "Es ist ein Fehler aufgetreten.")],
)
def test_an_apology_for_a_crash_is_reported_as_a_failure(route, outcome, reason):
    result = TurnResult(message_id="m1", text="Es ist ein Fehler aufgetreten.", routing_decision=route)

    report = turn_outcome_report("conv-1", TURN, RunFinishedBody(outcome="answered", result=result))

    assert report == {"conversation_id": "conv-1", "turn_id": TURN, "outcome": outcome, "reason": reason}

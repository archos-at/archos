import pytest

from agent.common.cost_tracking import CostTracker
from agent.common.cost_tracking import UsageEvent
from agent.observability.langfuse_trace_attributes import reset_contributions
from agent.observability.langfuse_trace_attributes import snapshot_contributions
from agent.observability.usage_rollup import record_usage_turn


@pytest.fixture(autouse=True)
def _clean():
    reset_contributions()
    yield
    reset_contributions()


def _tracker(*calls: tuple[int, int, float, str]) -> CostTracker:
    tracker = CostTracker(organization_id="org_1")
    for prompt, completion, cost, source in calls:
        tracker.record(
            UsageEvent(
                model="openai/gpt-x",
                requested_model=None,
                generation_id=None,
                prompt_tokens=prompt,
                completion_tokens=completion,
                total_tokens=prompt + completion,
                cached_tokens=0,
                reasoning_tokens=0,
                cost_usd=cost,
                cost_source=source,
                is_byok=None,
            )
        )
    return tracker


def _stamped(tracker: CostTracker) -> dict:
    record_usage_turn(tracker)
    return snapshot_contributions()["metadata"]


def test_the_turns_calls_tokens_and_dollars_land_on_the_trace():
    assert _stamped(_tracker((500, 100, 0.001, "usage_field"), (704, 231, 0.0011404, "usage_field"))) == {
        "usage_llm_calls": 2,
        "usage_prompt_tokens": 1204,
        "usage_completion_tokens": 331,
        "usage_total_tokens": 1535,
        "usage_cost_usd": 0.00214,
        "usage_cost_source": "usage_field",
    }


def test_the_cost_source_is_the_trackers_own():
    assert _stamped(_tracker((5, 1, 0.001, "estimate")))["usage_cost_source"] == "estimate"
    assert _stamped(_tracker((5, 1, 0.001, "estimate"), (5, 1, 0.0, "missing")))["usage_cost_source"] == "mixed"


def test_a_turn_without_a_call_says_so():
    assert _stamped(_tracker()) == {
        "usage_llm_calls": 0,
        "usage_prompt_tokens": 0,
        "usage_completion_tokens": 0,
        "usage_total_tokens": 0,
        "usage_cost_usd": 0.0,
        "usage_cost_source": "missing",
        "usage_error": "no_llm_calls",
    }

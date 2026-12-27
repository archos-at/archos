from agent.common.cost_tracking import CostTracker
from agent.observability.langfuse_trace_attributes import record_trace_metadata


def record_usage_turn(tracker: CostTracker) -> None:
    calls = tracker.events_recorded
    record_trace_metadata(
        usage_llm_calls=calls,
        usage_prompt_tokens=tracker.prompt_tokens,
        usage_completion_tokens=tracker.completion_tokens,
        usage_total_tokens=tracker.prompt_tokens + tracker.completion_tokens,
        usage_cost_usd=round(tracker.turn_cost_usd, 6),
        usage_cost_source=tracker.cost_source or "missing",
        usage_error=None if calls else "no_llm_calls",
    )

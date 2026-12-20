import asyncio
import json

import pytest

from agent.observability.turn_phases import observed_phase


@pytest.fixture
def steps():
    from nat.plugin_api import ContextState
    from nat.utils.reactive.subject import Subject

    state = ContextState.get()
    state.active_span_id_stack.set(["root"])
    state._event_stream.set(Subject())
    seen = []
    state.event_stream.get().subscribe(seen.append)
    yield seen
    state.active_span_id_stack.set(["root"])
    state._event_stream.set(Subject())


def _pairs(steps):
    starts = {step.UUID: step for step in steps if step.payload.event_type.value == "FUNCTION_START"}
    return {
        step.payload.name: (starts[step.UUID], step)
        for step in steps
        if step.payload.event_type.value == "FUNCTION_END"
    }


class TestObservedPhase:
    def test_a_raising_block_is_recorded_and_still_raises(self, steps):
        with pytest.raises(ValueError):
            with observed_phase("history.trim"):
                raise ValueError("boom")

        _, end = _pairs(steps)["history.trim"]
        assert json.loads(end.payload.data.output)["outcome"] == "error"
        assert json.loads(end.payload.data.output)["error"] == "ValueError"

    async def test_a_cancelled_block_is_recorded_as_cancelled(self, steps):
        async def held():
            with observed_phase("admission.wait"):
                await asyncio.sleep(10)

        task = asyncio.create_task(held())
        await asyncio.sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

        _, end = _pairs(steps)["admission.wait"]
        assert json.loads(end.payload.data.output)["outcome"] == "cancelled"

    async def test_gathered_phases_nest_under_the_caller_not_under_each_other(self, steps):
        from nat.plugin_api import ContextState

        async def branch(name: str, delay: float):
            with observed_phase(name):
                await asyncio.sleep(delay)

        await asyncio.gather(branch("setup.a", 0.03), branch("setup.b", 0.01))

        pairs = _pairs(steps)
        assert {start.parent_id for start, _ in pairs.values()} == {"root"}
        assert ContextState.get().active_span_id_stack.get() == ["root"]


class TestDecisionSpanLatency:
    def test_a_decision_spans_its_call_not_a_point(self, steps):
        from agent.observability.decision_trace import emit_decision_span

        emit_decision_span("turn", {"questions": ["q"], "states": 1}, {"decided": 1, "latency_ms": 540})

        start, end = _pairs(steps)["decide.turn"]
        assert abs((end.payload.event_timestamp - start.payload.event_timestamp) - 0.54) < 0.01

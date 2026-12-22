from __future__ import annotations

import json
from uuid import uuid4

import pytest

STATE = {"messages": ["the whole conversation " * 200]}


async def _exported(name: str, event_type: str = "FUNCTION_END") -> dict:
    from agent_testing.langfuse import _make_config

    from agent.observability.otel_header_redaction_exporter import otelcollector_redaction_telemetry_exporter
    from nat.data_models.span import Span

    span = Span(
        name=name,
        attributes={
            "nat.event_type": event_type,
            "input.value": json.dumps(STATE),
            "output.value": "update",
            "nat.metadata": json.dumps({"span_inputs": STATE}),
        },
    )
    async with otelcollector_redaction_telemetry_exporter(_make_config(), None) as exporter:
        processor = next(p for p in exporter._processors if type(p).__name__ == "GraphStateProcessor")
        await processor.process(span)
    return span.attributes


@pytest.mark.parametrize(
    "name", ["model", "tools", "SteeringMiddleware.before_model", "RoundBudgetMiddleware.after_model"]
)
async def test_a_graph_step_leaves_without_the_whole_state(name):
    attributes = await _exported(name)

    assert "whole conversation" not in json.dumps(attributes)
    assert attributes["output.value"] == "update"


@pytest.mark.parametrize(("name", "kind"), [("model", "LLM_END"), ("execute", "FUNCTION_END"), ("tools", "TOOL_END")])
async def test_a_generation_a_tool_and_any_other_function_keep_their_input(name, kind):
    assert "whole conversation" in (await _exported(name, kind))["input.value"]


async def test_every_processor_is_installed(caplog):
    await _exported("model")

    assert [record.message for record in caplog.records if "could not install" in record.message] == []


async def test_the_profiler_still_exports_a_node_s_state_under_these_names():
    from nat.data_models.intermediate_step import IntermediateStepType
    from nat.plugins.langchain.callback_handler import LangchainProfilerHandler

    handler = LangchainProfilerHandler()
    pushed = []
    handler.step_manager = type("Steps", (), {"push_intermediate_step": lambda self, step: pushed.append(step)})()

    await handler.on_chain_start({}, STATE, run_id=uuid4(), name="SteeringMiddleware.before_model")

    assert pushed[0].event_type == IntermediateStepType.FUNCTION_START
    assert (pushed[0].name, pushed[0].data.input) == ("SteeringMiddleware.before_model", STATE)

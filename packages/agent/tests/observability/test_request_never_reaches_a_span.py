import json
import logging

import pytest
from starlette.datastructures import Headers
from starlette.datastructures import QueryParams

from agent.observability.otel_header_redaction_exporter import OtelCollectorRedactionTelemetryExporter
from agent.observability.otel_header_redaction_exporter import otelcollector_redaction_telemetry_exporter
from nat.data_models.intermediate_step import IntermediateStepPayload
from nat.data_models.intermediate_step import IntermediateStepType
from nat.data_models.intermediate_step import StreamEventData
from nat.data_models.intermediate_step import TraceMetadata
from nat.plugin_api import Context
from nat.plugin_api import ContextState
from nat.runtime.user_metadata import RequestAttributes
from nat.utils.reactive.subject import Subject

PRIVATE = "only-the-request-has-this"


def _request() -> RequestAttributes:
    attributes = RequestAttributes()
    request = attributes._request
    request.method = f"{PRIVATE}-method"
    request.url_path = f"/{PRIVATE}/path"
    request.headers = Headers(
        {"authorization": f"Bearer {PRIVATE}", "x-request-context": PRIVATE, "a-header-added-later": PRIVATE}
    )
    request.query_params = QueryParams({"token": PRIVATE})
    request.path_params = {"link": PRIVATE}
    request.client_host = f"{PRIVATE}-host"
    request.cookies = {"wos-session": PRIVATE}
    request.payload = {"password": PRIVATE}
    return attributes


@pytest.fixture
def turn():
    state = ContextState()
    state.event_stream.set(Subject())
    before = state.metadata.get()
    state.metadata.set(_request())
    yield state
    state.metadata.set(before)


def _step(uuid: str, event: IntermediateStepType, name: str, **fields) -> IntermediateStepPayload:
    return IntermediateStepPayload(
        UUID=uuid,
        event_type=event,
        name=name,
        metadata=TraceMetadata(provided_metadata={"workflow_run_id": f"run-of-{name}"}),
        **fields,
    )


def _run_a_turn(state: ContextState) -> None:
    steps = Context(state).intermediate_step_manager
    kind = IntermediateStepType
    question, answer = StreamEventData(input="the question"), StreamEventData(output="the answer")
    steps.push_intermediate_step(_step("w", kind.WORKFLOW_START, "workflow", data=question))
    steps.push_intermediate_step(_step("t", kind.TOOL_START, "tool", data=question))
    steps.push_intermediate_step(_step("t", kind.TOOL_END, "tool", data=answer))
    steps.push_intermediate_step(_step("w", kind.WORKFLOW_END, "workflow", data=answer))


async def _export(state: ContextState, monkeypatch, **replaced) -> None:
    config = OtelCollectorRedactionTelemetryExporter(
        _type="otelcollector_redaction", project="backend-chat", endpoint="http://otel-collector:4318/v1/traces"
    )
    async with otelcollector_redaction_telemetry_exporter(config, None) as shared:
        for name, method in replaced.items():
            monkeypatch.setattr(type(shared), name, method)
        exporter = shared.create_isolated_instance(state)
        async with exporter.start():
            _run_a_turn(state)
            await exporter.wait_for_tasks()


async def test_no_span_of_a_turn_carries_anything_of_the_http_request(turn, monkeypatch):
    sent = []

    async def send(_self, spans):
        sent.extend(spans)

    await _export(turn, monkeypatch, export_otel_spans=send)

    assert sorted(span.name for span in sent) == ["tool", "workflow"]
    for span in sent:
        assert PRIVATE not in json.dumps(dict(span.attributes), default=str)
        assert json.loads(span.attributes["nat.metadata"])["provided_metadata"] == {
            "workflow_run_id": f"run-of-{span.name}"
        }


async def test_the_log_line_of_a_failed_export_carries_nothing_of_the_http_request(turn, monkeypatch, caplog):
    async def fail(_self, _item):
        raise RuntimeError("the pipeline broke")

    with caplog.at_level(logging.DEBUG):
        await _export(turn, monkeypatch, _process_pipeline=fail)

    assert "Failed to export item" in caplog.text
    assert PRIVATE not in caplog.text

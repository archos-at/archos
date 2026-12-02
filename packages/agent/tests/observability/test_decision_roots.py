from __future__ import annotations

import contextvars
import json

import pytest
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from agent.observability import decision_trace
from agent.observability import direct_trace
from agent.observability.decision_trace import decision_observation
from agent.observability.decision_trace import emit_decision_span
from agent.observability.langfuse_trace_attributes import IDENTITY_ATTRIBUTES_ENV


@pytest.fixture(autouse=True)
def fresh_provider(monkeypatch):
    monkeypatch.delenv(direct_trace.ENDPOINT_ENV, raising=False)
    monkeypatch.delenv(IDENTITY_ATTRIBUTES_ENV, raising=False)
    monkeypatch.setenv("APP_ENV", "staging")
    monkeypatch.setenv("GIT_SHA", "abc123")
    direct_trace.reset_tracer_provider()
    yield
    direct_trace.reset_tracer_provider()


@pytest.fixture
def exporter():
    memory = InMemorySpanExporter()
    direct_trace.install_tracer_provider(None, env={"GIT_SHA": "abc123"}, exporter=memory)
    return memory


def _spans(memory: InMemorySpanExporter):
    direct_trace._provider.force_flush()
    return list(memory.get_finished_spans())


def _decide(slot: str = "revision:triage") -> None:
    body_in, body_out = decision_observation(
        questions=["changed", "kind"],
        states=3,
        answers=[{"changed": 0.91}],
        model="typesafe/jev-1.13",
        latency_ms=420,
        input_tokens=600,
        output_tokens=40,
        cost_usd=0.00003,
    )
    emit_decision_span(slot, body_in, body_out)


def _isolated(fn):
    return contextvars.copy_context().run(fn)


def test_a_decision_outside_a_turn_and_any_surface_is_its_own_root_generation(exporter):
    _isolated(_decide)

    (span,) = _spans(exporter)
    attributes = dict(span.attributes)
    assert span.parent is None
    assert span.name == "decide.revision:triage"
    assert attributes["langfuse.observation.type"] == "generation"
    assert attributes["langfuse.trace.name"] == decision_trace.DECISION_TRACE_NAME
    assert attributes["langfuse.environment"] == "staging"
    assert attributes["langfuse.release"] == "abc123"
    assert "feature:decision" in attributes["langfuse.trace.tags"]
    assert attributes["langfuse.observation.metadata.slot"] == "revision:triage"
    assert json.loads(attributes["langfuse.observation.input"]) == {"questions": ["changed", "kind"], "states": 3}
    output = json.loads(attributes["langfuse.observation.output"])
    assert output["answers"] == [{"changed": 0.91}] and output["decided"] == 3
    assert attributes["langfuse.observation.model.name"] == "typesafe/jev-1.13"
    assert attributes["gen_ai.usage.input_tokens"] == 600
    assert attributes["gen_ai.usage.output_tokens"] == 40
    assert json.loads(attributes["langfuse.observation.cost_details"]) == {"total": 0.00003}
    assert (span.end_time - span.start_time) == pytest.approx(420_000_000, rel=0.05)


def test_the_decisions_of_one_request_share_the_root_its_surface_names(exporter):
    def request():
        with direct_trace.observed_surface("revision-recheck", metadata={"marks": 2}):
            _decide("revision:recheck")
            _decide("revision:place")

    _isolated(request)

    spans = _spans(exporter)
    [root] = [span for span in spans if span.parent is None]
    children = [span for span in spans if span.parent is not None]
    assert root.name == "revision-recheck"
    assert root.attributes["langfuse.trace.name"] == "revision-recheck"
    assert root.attributes["langfuse.trace.metadata.marks"] == 2
    assert "feature:revision-recheck" in root.attributes["langfuse.trace.tags"]
    assert sorted(span.name for span in children) == ["decide.revision:place", "decide.revision:recheck"]
    for child in children:
        assert child.context.trace_id == root.context.trace_id
        assert child.parent.span_id == root.context.span_id
        assert "langfuse.trace.name" not in child.attributes
        assert child.attributes["langfuse.observation.type"] == "generation"
        assert child.attributes["gen_ai.usage.input_tokens"] == 600
    assert root.end_time >= max(child.end_time for child in children)


def test_a_surface_without_a_decision_sends_nothing(exporter):
    def request():
        with direct_trace.observed_surface("site-photo-check"):
            pass

    _isolated(request)

    assert _spans(exporter) == []


def test_a_decision_in_an_ingest_file_nests_under_its_trace(exporter):
    def ingest():
        with direct_trace.observed_span("ingest-file", metadata={"job_id": "j1"}):
            _decide("ingest:page_map")

    _isolated(ingest)

    spans = _spans(exporter)
    [root] = [span for span in spans if span.parent is None]
    [decision] = [span for span in spans if span.parent is not None]
    assert root.name == "ingest-file"
    assert decision.name == "decide.ingest:page_map"
    assert decision.parent.span_id == root.context.span_id
    assert "langfuse.trace.name" not in decision.attributes


def test_identity_is_on_the_root_only_where_identity_attributes_are_on(exporter, monkeypatch):
    def request():
        with direct_trace.observed_surface("revision-compare", organization_id="org_1", project_id="p_1"):
            _decide()

    _isolated(request)
    [root] = [span for span in _spans(exporter) if span.parent is None]
    assert "langfuse.trace.metadata.organization_id" not in root.attributes
    assert "org:org_1" not in root.attributes["langfuse.trace.tags"]

    exporter.clear()
    monkeypatch.setenv(IDENTITY_ATTRIBUTES_ENV, "true")
    _isolated(request)
    [root] = [span for span in _spans(exporter) if span.parent is None]
    assert root.attributes["langfuse.trace.metadata.organization_id"] == "org_1"
    assert root.attributes["langfuse.trace.metadata.project_id"] == "p_1"
    assert "org:org_1" in root.attributes["langfuse.trace.tags"]


def test_an_image_never_reaches_the_trace(exporter):
    picture = "data:image/png;base64," + "A" * 400

    def decide():
        emit_decision_span("photo:which", {"questions": [picture], "states": 1}, {"decided": 1})

    _isolated(decide)

    (span,) = _spans(exporter)
    assert "data:image" not in span.attributes["langfuse.observation.input"]


def test_inside_a_turn_the_decision_stays_a_step_of_the_turn(exporter, monkeypatch):
    from nat.plugin_api import ContextState
    from nat.utils.reactive.subject import Subject

    steps: list[str] = []
    monkeypatch.setattr(
        "agent.observability.retrieval_trace.emit_step_span", lambda name, *args, **kwargs: steps.append(name)
    )

    def turn():
        stream = Subject()
        stream.subscribe(lambda step: None)
        ContextState.get().event_stream.set(stream)
        assert decision_trace.turn_is_open()
        _decide("rooms:reading")

    _isolated(turn)

    assert steps == ["decide.rooms:reading"]
    assert _spans(exporter) == []


def test_a_turn_that_has_ended_no_longer_holds_its_decisions():
    from nat.plugin_api import ContextState
    from nat.utils.reactive.subject import Subject

    def after_the_turn():
        stream = Subject()
        stream.subscribe(lambda step: None)
        ContextState.get().event_stream.set(stream)
        stream.on_complete()
        return decision_trace.turn_is_open()

    assert _isolated(after_the_turn) is False
    assert _isolated(decision_trace.turn_is_open) is False

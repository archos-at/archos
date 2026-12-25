from __future__ import annotations

import json

import httpx
import pytest
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import StatusCode

from agent.observability import direct_trace
from agent.observability import step_trace

_MESSAGES = [
    {"role": "system", "content": "Name the chat."},
    {"role": "user", "content": "Brandschutz im Stiegenhaus"},
]

_RESPONSE = {
    "id": "gen-1764561600-abc",
    "model": "openai/gpt-6-luna-20260901",
    "choices": [{"message": {"content": '{"title": "Brandschutz Stiegenhaus"}'}, "finish_reason": "stop"}],
    "usage": {
        "prompt_tokens": 120,
        "completion_tokens": 40,
        "total_tokens": 160,
        "prompt_tokens_details": {"cached_tokens": 20},
        "completion_tokens_details": {"reasoning_tokens": 10},
        "cost": 0.00042,
    },
}


@pytest.fixture(autouse=True)
def fresh_provider(monkeypatch):
    monkeypatch.delenv(direct_trace.ENDPOINT_ENV, raising=False)
    monkeypatch.setenv("APP_ENV", "staging")
    monkeypatch.setenv("GIT_SHA", "abc123")
    monkeypatch.setenv("POSTHOG_APP_HOST", "app.dev.example.test")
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
    return memory.get_finished_spans()


async def test_without_an_endpoint_the_route_exception_still_propagates_unchanged():
    error = httpx.ConnectError("boom")
    with pytest.raises(httpx.ConnectError) as raised:
        async with direct_trace.observed_generation("skill-review", model="m", messages=_MESSAGES):
            raise error
    assert raised.value is error


async def test_a_call_becomes_one_root_generation_with_usage_cost_and_content(exporter):
    async with direct_trace.observed_generation(
        "conversation-title",
        model="openai/gpt-6-luna",
        messages=_MESSAGES,
        session_id="conv-1",
        metadata={"step": "distill", "ignored": {"nested": True}},
    ) as generation:
        generation.finish(_RESPONSE)

    (span,) = _spans(exporter)
    attributes = dict(span.attributes)
    assert span.parent is None
    assert span.name == "conversation-title"
    assert attributes["langfuse.observation.type"] == "generation"
    assert attributes["langfuse.trace.name"] == "conversation-title"
    assert attributes["langfuse.environment"] == "staging"
    assert attributes["langfuse.release"] == "abc123"
    assert list(attributes["langfuse.trace.tags"]) == [
        "feature:conversation-title",
        "surface:auxiliary",
        "app_host:app.dev.example.test",
    ]
    assert attributes["langfuse.session.id"] == "conv-1"
    assert attributes["langfuse.trace.metadata.feature"] == "conversation-title"
    assert attributes["langfuse.trace.metadata.step"] == "distill"
    assert attributes["langfuse.trace.metadata.finish_reason"] == "stop"
    assert "langfuse.trace.metadata.ignored" not in attributes
    assert attributes["gen_ai.request.model"] == "openai/gpt-6-luna"
    assert attributes["langfuse.observation.model.name"] == "openai/gpt-6-luna-20260901"
    assert attributes["gen_ai.usage.input_tokens"] == 120
    assert attributes["gen_ai.usage.output_tokens"] == 40
    assert json.loads(attributes["langfuse.observation.usage_details"]) == {
        "input": 100,
        "output": 30,
        "total": 160,
        "input_cache_read": 20,
        "output_reasoning_tokens": 10,
    }
    assert json.loads(attributes["langfuse.observation.cost_details"]) == {"total": 0.00042}
    assert attributes["langfuse.observation.metadata.provider_generation_id"] == "gen-1764561600-abc"
    assert json.loads(attributes["langfuse.observation.input"]) == _MESSAGES
    assert attributes["langfuse.observation.output"] == '{"title": "Brandschutz Stiegenhaus"}'
    assert "langfuse.observation.level" not in attributes
    assert span.status.status_code is not StatusCode.ERROR


async def test_no_session_is_claimed_without_a_conversation(exporter):
    async with direct_trace.observed_generation("project-summary", model="m", messages=_MESSAGES) as generation:
        generation.finish({"choices": [{"message": {"content": "x"}}]})

    (span,) = _spans(exporter)
    assert "langfuse.session.id" not in span.attributes
    assert "langfuse.observation.usage_details" not in span.attributes


async def test_a_failed_call_is_an_error_generation_and_the_exception_reaches_the_route(exporter):
    request = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    error = httpx.HTTPStatusError("429", request=request, response=httpx.Response(429, request=request))

    with pytest.raises(httpx.HTTPStatusError) as raised:
        async with direct_trace.observed_generation("feedback-digest", model="m", messages=_MESSAGES):
            raise error

    assert raised.value is error
    (span,) = _spans(exporter)
    assert span.attributes["langfuse.observation.level"] == "ERROR"
    assert span.attributes["langfuse.observation.status_message"] == "HTTPStatusError: HTTP 429"
    assert span.status.status_code is StatusCode.ERROR


@pytest.mark.parametrize("response", [None, "not json", {"choices": None, "usage": "x"}, {"choices": [None]}])
async def test_an_unreadable_reply_never_raises_into_the_route(exporter, response):
    async with direct_trace.observed_generation("consistency-check", model="m", messages=_MESSAGES) as generation:
        generation.finish(response)

    (span,) = _spans(exporter)
    assert "langfuse.observation.output" not in span.attributes


async def test_a_broken_tracer_never_raises_into_the_route(monkeypatch, exporter):
    class _Broken:
        def start_span(self, *args, **kwargs):
            raise RuntimeError("exporter is gone")

    monkeypatch.setattr(direct_trace, "_tracer", _Broken())

    async with direct_trace.observed_generation("lesson-distill", model="m", messages=_MESSAGES) as generation:
        generation.finish(_RESPONSE)

    assert _spans(exporter) == ()


class TestDeployment:
    def test_a_span_the_hatchet_sdk_starts_on_the_provider_names_the_deployment(self, exporter):
        direct_trace.tracer_provider().get_tracer("hatchet_sdk").start_span("hatchet.start_step_run").end()

        (span,) = _spans(exporter)
        assert span.attributes["langfuse.environment"] == "staging"
        assert span.attributes["langfuse.release"] == "abc123"
        assert list(span.attributes["langfuse.trace.tags"]) == ["app_host:app.dev.example.test"]

    async def test_without_a_host_no_deployment_tag_is_invented(self, monkeypatch, exporter):
        monkeypatch.delenv("POSTHOG_APP_HOST")
        async with direct_trace.observed_generation("conversation-title", model="m", messages=_MESSAGES) as generation:
            generation.finish(_RESPONSE)

        (span,) = _spans(exporter)
        assert list(span.attributes["langfuse.trace.tags"]) == ["feature:conversation-title", "surface:auxiliary"]


class TestObservedSpan:
    def test_a_nested_generation_never_claims_its_files_trace(self, exporter):
        with direct_trace.observed_span("ingest-file", metadata={"job_id": "job-1"}):
            with direct_trace.observed_generation("ingest-vision", model="m", messages=[]) as generation:
                generation.finish({"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]})

        spans = {span.name: span for span in _spans(exporter)}
        child, parent = spans["ingest-vision"].attributes, spans["ingest-file"].attributes
        assert [key for key in child if key.startswith("langfuse.trace.")] == ["langfuse.trace.tags"], dict(child)
        assert list(child["langfuse.trace.tags"]) == ["app_host:app.dev.example.test"]
        assert "langfuse.session.id" not in child
        assert child["langfuse.observation.metadata.feature"] == "ingest-vision"
        assert child["langfuse.observation.metadata.finish_reason"] == "stop"
        assert parent["langfuse.trace.name"] == "ingest-file"

    def test_a_body_that_raises_is_an_error_span(self, exporter):
        with pytest.raises(RuntimeError), direct_trace.observed_span("folder-cards-trigger"):
            raise RuntimeError("unreachable")

        (span,) = _spans(exporter)
        assert span.attributes["langfuse.observation.level"] == "ERROR"
        assert span.attributes["langfuse.observation.status_message"] == "RuntimeError"
        assert span.status.status_code is StatusCode.ERROR


TRACE = "daf12afab6900789c3ab89274a2a360f"
PARENT = "f1ac1027947a45e6"


async def test_a_generation_under_a_forwarded_traceparent_joins_the_trace_of_its_trigger(exporter):
    with direct_trace.continued_from(f"00-{TRACE}-{PARENT}-01"):
        async with direct_trace.observed_generation("folder-card", model="m", messages=_MESSAGES) as generation:
            generation.finish(_RESPONSE)

    (span,) = _spans(exporter)
    assert format(span.context.trace_id, "032x") == TRACE
    assert format(span.parent.span_id, "016x") == PARENT
    assert "langfuse.trace.name" not in span.attributes, "the trace keeps the name its trigger gave it"
    assert span.attributes["langfuse.observation.metadata.feature"] == "folder-card"


class TestObservedStep:
    def test_a_step_under_a_forwarded_traceparent_is_a_child_of_the_door_call_and_holds_its_decisions(self, exporter):
        with (
            direct_trace.continued_from(f"00-{TRACE}-{PARENT}-01"),
            step_trace.observed_step(
                "tool.law_lookup",
                trace_name="backend-tool-call",
                metadata={"tool": "law_lookup", "operation": "law-lookup"},
            ) as step,
        ):
            direct_trace.record_generation("decide.passages", {"asked": 1}, {"decided": 1}, feature="decision")
            step.outcome("answered")

        spans = {span.name: span for span in _spans(exporter)}
        tool, decision = spans["tool.law_lookup"], spans["decide.passages"]
        assert format(tool.context.trace_id, "032x") == TRACE
        assert format(tool.parent.span_id, "016x") == PARENT
        assert decision.parent.span_id == tool.context.span_id
        attributes = dict(tool.attributes)
        assert "langfuse.trace.name" not in attributes
        assert attributes["langfuse.observation.type"] == "span"
        assert attributes["langfuse.observation.metadata.tool"] == "law_lookup"
        assert attributes["langfuse.observation.metadata.operation"] == "law-lookup"
        assert attributes["langfuse.observation.metadata.outcome"] == "answered"
        assert isinstance(attributes["langfuse.observation.metadata.duration_ms"], int)
        assert tool.status.status_code != StatusCode.ERROR

    def test_without_a_traceparent_the_step_is_its_own_named_trace(self, exporter):
        with (
            direct_trace.continued_from(None),
            step_trace.observed_step(
                "tool.law_lookup", trace_name="backend-tool-call", metadata={"tool": "law_lookup"}
            ) as step,
        ):
            step.outcome("answered")

        (span,) = _spans(exporter)
        assert span.parent is None
        assert span.attributes["langfuse.trace.name"] == "backend-tool-call"
        assert span.attributes["langfuse.trace.metadata.outcome"] == "answered"

    def test_a_refusal_is_a_warning_with_its_code_and_still_reaches_the_route(self, exporter):
        with (
            pytest.raises(LookupError),
            step_trace.observed_step("tool.law_lookup", trace_name="backend-tool-call") as step,
        ):
            step.outcome("refused", level="WARNING", message="HTTP 403 context_envelope_required")
            raise LookupError

        (span,) = _spans(exporter)
        assert span.attributes["langfuse.observation.level"] == "WARNING"
        assert span.attributes["langfuse.observation.status_message"] == "HTTP 403 context_envelope_required"
        assert span.status.status_code != StatusCode.ERROR

    def test_a_failure_no_one_named_is_an_error(self, exporter):
        with pytest.raises(RuntimeError), step_trace.observed_step("tool.law_lookup", trace_name="backend-tool-call"):
            raise RuntimeError("boom")

        (span,) = _spans(exporter)
        assert span.attributes["langfuse.observation.level"] == "ERROR"
        assert span.status.status_code == StatusCode.ERROR


def test_a_reply_with_an_id_but_no_usage_still_names_its_generation() -> None:
    reply = {"id": "gen-1764561600-xyz", "choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]}

    attributes = direct_trace.generation_result_attributes(reply)

    assert attributes["langfuse.observation.metadata.provider_generation_id"] == "gen-1764561600-xyz"

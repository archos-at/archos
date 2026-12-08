from __future__ import annotations

import asyncio
import json

import pytest
from knowledge_layer.search import timing
from knowledge_layer.search.query_embeddings import QueryEmbeddingCache
from knowledge_layer.vector_store.round_trips import TimedClient
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from agent.observability import direct_trace


class _Client:
    def count(self, *_args, **_kwargs):
        return 7

    def query_points(self, *_args, **_kwargs):
        return []


@pytest.fixture
def exporter(monkeypatch):
    monkeypatch.delenv(direct_trace.ENDPOINT_ENV, raising=False)
    direct_trace.reset_tracer_provider()
    memory = InMemorySpanExporter()
    direct_trace.install_tracer_provider(None, env={}, exporter=memory)
    yield memory
    direct_trace.reset_tracer_provider()


def _finished(memory: InMemorySpanExporter) -> dict:
    direct_trace._provider.force_flush()
    return {span.name: span for span in memory.get_finished_spans()}


def _searched_in_a_thread() -> None:
    client = TimedClient(_Client())
    with timing.search_step("search.qdrant", collection="proj_1", channel="query") as out:
        client.count("alias")
        client.query_points("alias")
        timing.note(hits=3)
        out["filtered"] = False


async def test_a_web_search_step_is_a_child_of_its_retrieval_with_its_qdrant_round_trips(exporter):
    with direct_trace.observed_retrieval("workspace-search", step="retrieve.workspace_search", query={}):
        await asyncio.to_thread(_searched_in_a_thread)

    spans = _finished(exporter)
    step, retrieval = spans["search.qdrant"], spans["retrieve.workspace_search"]
    assert step.parent.span_id == retrieval.context.span_id
    assert json.loads(step.attributes[direct_trace.INPUT_ATTRIBUTE]) == {"collection": "proj_1", "channel": "query"}
    output = json.loads(step.attributes[direct_trace.OUTPUT_ATTRIBUTE])
    assert output["outcome"] == "ok"
    assert output["hits"] == 3
    assert output["qdrant_calls"] == 2
    assert output["qdrant_by_call"] == {"count": 1, "query_points": 1}
    assert step.start_time <= step.end_time


def test_a_step_outside_any_trace_never_raises_and_records_nothing(exporter):
    _searched_in_a_thread()

    assert "search.qdrant" not in _finished(exporter)


def test_a_failed_step_still_records_its_outcome_and_lets_the_error_through(exporter):
    with direct_trace.observed_retrieval("workspace-search", step="retrieve.workspace_search", query={}):
        with pytest.raises(TimeoutError), timing.search_step("search.cross_encoder"):
            raise TimeoutError

    output = json.loads(_finished(exporter)["search.cross_encoder"].attributes[direct_trace.OUTPUT_ATTRIBUTE])
    assert output["outcome"] == "error"
    assert output["error"] == "TimeoutError"


def test_the_query_embedding_cache_says_whether_it_answered_from_memory():
    cache = QueryEmbeddingCache()

    assert cache.embed_with_state(("m", "q"), lambda: [1.0]) == ([1.0], "miss")
    assert cache.embed_with_state(("m", "q"), lambda: [2.0]) == ([1.0], "hit")

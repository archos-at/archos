import json

import httpx
import pytest
from langchain_core.messages import HumanMessage
from langchain_openai import ChatOpenAI

from agent.common.cost_tracking import CostTracker
from agent.observability.langfuse_trace_attributes import UsageAttributeProcessor
from nat.data_models.span import Span
from nat.observability.mixin.serialize_mixin import SerializeMixin
from nat.plugins.langchain.callback_handler import LangchainProfilerHandler

MODEL = "openai/gpt-6.1-terra"
USAGE = {
    "prompt_tokens": 30_000,
    "completion_tokens": 500,
    "total_tokens": 30_500,
    "cost": 0.074,
    "is_byok": False,
    "prompt_tokens_details": {"cached_tokens": 24_000, "cache_write_tokens": 3_000},
    "completion_tokens_details": {"reasoning_tokens": 0},
}
STREAM_ID = "gen-1764500000-STREAM"
INVOKE_ID = "gen-1764500000-INVOKE"


def _openrouter(request: httpx.Request) -> httpx.Response:
    if json.loads(request.content).get("stream"):

        def chunk(**fields):
            return {"id": STREAM_ID, "object": "chat.completion.chunk", "created": 0, "model": MODEL, **fields}

        stream = [
            chunk(choices=[{"index": 0, "delta": {"role": "assistant", "content": "hi"}, "finish_reason": None}]),
            chunk(choices=[{"index": 0, "delta": {}, "finish_reason": "stop"}]),
            chunk(choices=[], usage=USAGE),
        ]
        body = "".join(f"data: {json.dumps(c)}\n\n" for c in stream) + "data: [DONE]\n\n"
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})
    return httpx.Response(
        200,
        json={
            "id": INVOKE_ID,
            "object": "chat.completion",
            "created": 0,
            "model": MODEL,
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "hi"}, "finish_reason": "stop"}],
            "usage": USAGE,
        },
    )


class _Steps:
    def __init__(self) -> None:
        self.pushed: list = []

    def push_intermediate_step(self, payload) -> None:
        self.pushed.append(payload)


async def _call(*, streaming: bool, callbacks: list) -> None:
    llm = ChatOpenAI(
        model=MODEL,
        api_key="test",  # pragma: allowlist secret
        base_url="https://openrouter.ai/api/v1",
        http_async_client=httpx.AsyncClient(transport=httpx.MockTransport(_openrouter)),
    )
    runnable = llm.bind(stream=True) if streaming else llm
    await runnable.ainvoke([HumanMessage(content="q")], config={"callbacks": callbacks})


def _profiler() -> LangchainProfilerHandler:
    profiler = LangchainProfilerHandler()
    profiler.step_manager = _Steps()
    return profiler


def _llm_end_span(profiler: LangchainProfilerHandler) -> Span:
    (end,) = [step for step in profiler.step_manager.pushed if step.event_type == "LLM_END"]
    metadata, _ = SerializeMixin()._serialize_payload(end.metadata.model_dump())
    token_usage = end.usage_info.token_usage
    return Span(
        name=MODEL,
        attributes={
            "nat.event_type": "LLM_START",
            "llm.token_count.prompt": token_usage.prompt_tokens,
            "llm.token_count.completion": token_usage.completion_tokens,
            "llm.token_count.total": token_usage.total_tokens,
            "nat.metadata": metadata,
        },
    )


@pytest.mark.parametrize(
    ("streaming", "generation_id"), [(True, STREAM_ID), (False, INVOKE_ID)], ids=["stream", "invoke"]
)
async def test_the_llm_end_span_carries_cache_tokens_cost_and_the_openrouter_id(streaming, generation_id):
    profiler = _profiler()
    await _call(streaming=streaming, callbacks=[profiler])
    span = await UsageAttributeProcessor().process(_llm_end_span(profiler))

    assert json.loads(span.attributes["langfuse.observation.usage_details"]) == {
        "input": 3_000,
        "output": 500,
        "total": 30_500,
        "input_cache_read": 24_000,
        "input_cache_creation": 3_000,
    }
    assert json.loads(span.attributes["langfuse.observation.cost_details"]) == {"total": 0.074}
    assert span.attributes["langfuse.observation.metadata.provider_generation_id"] == generation_id


@pytest.mark.parametrize(
    ("streaming", "generation_id"), [(True, STREAM_ID), (False, INVOKE_ID)], ids=["stream", "invoke"]
)
async def test_the_ledger_books_the_openrouter_generation_id(streaming, generation_id):
    tracker = CostTracker(organization_id="org_1")
    await _call(streaming=streaming, callbacks=[tracker])

    payload = tracker._pending[0].to_payload()
    assert payload["generationId"] == generation_id
    assert (payload["cachedTokens"], payload["cacheWriteTokens"], payload["costUsd"]) == (24_000, 3_000, 0.074)


async def test_a_responses_call_carries_its_cache_tokens_and_cost_to_the_span():
    body = {
        "id": "gen-1764500000-RESPONSES",
        "object": "response",
        "created_at": 0,
        "model": MODEL,
        "status": "completed",
        "output": [
            {
                "type": "message",
                "id": "msg_1",
                "role": "assistant",
                "status": "completed",
                "content": [{"type": "output_text", "text": "hi", "annotations": []}],
            }
        ],
        "parallel_tool_calls": True,
        "tool_choice": "auto",
        "tools": [],
        "usage": {
            "input_tokens": 30_000,
            "input_tokens_details": {"cached_tokens": 24_000},
            "output_tokens": 500,
            "output_tokens_details": {"reasoning_tokens": 0},
            "total_tokens": 30_500,
            "cost": 0.074,
        },
    }
    llm = ChatOpenAI(
        model=MODEL,
        api_key="test",  # pragma: allowlist secret
        base_url="https://openrouter.ai/api/v1",
        use_responses_api=True,
        http_async_client=httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=body))),
    )
    profiler = _profiler()
    await llm.ainvoke([HumanMessage(content="q")], config={"callbacks": [profiler]})

    span = await UsageAttributeProcessor().process(_llm_end_span(profiler))

    details = json.loads(span.attributes["langfuse.observation.usage_details"])
    assert (details["input"], details["input_cache_read"]) == (6_000, 24_000)
    assert json.loads(span.attributes["langfuse.observation.cost_details"]) == {"total": 0.074}

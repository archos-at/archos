from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
import openai
import pytest
import yaml
from langchain.agents import create_agent
from langchain.agents.middleware import model_retry as langchain_retry
from langchain_core.messages import HumanMessage

import nat.plugins.langchain.llm  # noqa: F401 - registers the agent runtime's LangChain clients
from agent.common.llm_factory import get_langchain_llm
from agent.common.model_retry import model_retry
from agent.common.model_retry import transient_model_error
from nat.builder.workflow_builder import WorkflowBuilder
from nat.llm.openai_llm import OpenAIModelConfig

CONFIG = Path(__file__).resolve().parents[4] / "configs" / "config_oib_openrouter.yml"


def _chat_model_config() -> OpenAIModelConfig:
    configured = yaml.safe_load(CONFIG.read_text())["llms"]["research_llm"]
    here = {"model_name": "openai/some-model", "base_url": "http://127.0.0.1:9/v1", "api_key": "test-key"}
    return OpenAIModelConfig(**{key: value for key, value in {**configured, **here}.items() if key != "_type"})


def _overloaded(request: httpx.Request) -> httpx.Response:
    return httpx.Response(503, json={"error": {"message": "overloaded", "code": 503}}, request=request)


def _silent(request: httpx.Request) -> httpx.Response:
    raise httpx.ReadTimeout("slow", request=request)


@pytest.fixture
def requests_until_it_fails(monkeypatch):
    async def at_once(_delay: float) -> None:
        return None

    monkeypatch.setattr(langchain_retry.asyncio, "sleep", at_once)

    async def count(answer: Callable[[httpx.Request], httpx.Response], *, streaming: bool) -> int:
        sent: list[httpx.Request] = []

        async def handle(_transport: Any, request: httpx.Request) -> httpx.Response:
            sent.append(request)
            return answer(request)

        monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", handle)
        asked = {"messages": [HumanMessage("Frage")]}
        async with WorkflowBuilder() as builder:
            await builder.add_llm("chat", _chat_model_config())
            graph = create_agent(await get_langchain_llm(builder, "chat"), [], middleware=[model_retry()])
            with pytest.raises(openai.APIError):
                if streaming:
                    async for _ in graph.astream(asked, stream_mode="messages"):
                        pass
                else:
                    await graph.ainvoke(asked)
        return len(sent)

    return count


@pytest.mark.parametrize("streaming", [False, True])
@pytest.mark.parametrize("answer", [_overloaded, _silent])
async def test_the_chat_model_is_asked_three_times_before_a_step_fails(requests_until_it_fails, answer, streaming):
    assert await requests_until_it_fails(answer, streaming=streaming) == 3


def _status(code: int) -> openai.APIStatusError:
    request = httpx.Request("POST", "https://models.example.test")
    return openai.APIStatusError("refused", response=httpx.Response(code, request=request), body=None)


def _in_stream(code: Any) -> openai.APIError:
    return openai.APIError("failed", httpx.Request("POST", "https://models.example.test"), body={"code": code})


@pytest.mark.parametrize(
    ("error", "transient"),
    [
        (_status(408), True),
        (_status(429), True),
        (_status(502), True),
        (_status(400), False),
        (_status(402), False),
        (_in_stream(502), True),
        (_in_stream("rate_limit_exceeded"), True),
        (_in_stream("invalid_prompt"), False),
        (openai.APIError("rate_limit_exceeded", httpx.Request("POST", "https://m.test"), body=None), True),
        (ValueError({"message": "Provider returned error", "code": 502}), True),
        (ValueError({"message": "Bad request", "code": 400}), False),
        (ValueError("ResponseError(code='rate_limit_exceeded', message='retry shortly')"), True),
        (ValueError("no tools were given"), False),
    ],
)
def test_what_is_worth_a_second_attempt(error, transient):
    assert transient_model_error(error) is transient

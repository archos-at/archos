from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from typing import Any

from langchain.agents.middleware import ModelRetryMiddleware

from agent.common.llm_factory import retry_messages

MODEL_RETRIES = 2
RETRYABLE_CLIENT_STATUSES = frozenset({408, 409, 429})


def _stated_code(exc: Exception) -> Any:
    import openai

    if isinstance(exc, openai.APIStatusError):
        return exc.status_code
    if isinstance(exc, openai.APIError):
        return exc.code
    body = exc.args[0] if isinstance(exc, ValueError) and exc.args else None
    return body.get("code") if isinstance(body, Mapping) else None


def transient_model_error(exc: Exception) -> bool:
    import openai

    if isinstance(exc, openai.APIConnectionError):
        return True
    code = str(_stated_code(exc))
    if code.isdigit():
        return int(code) in RETRYABLE_CLIENT_STATUSES or 500 <= int(code) < 600
    return any(message in f"{code} {exc}" for message in retry_messages(None))


def model_retry() -> ModelRetryMiddleware:
    return ModelRetryMiddleware(
        max_retries=MODEL_RETRIES,
        initial_delay=2.0,
        backoff_factor=4.0,
        retry_on=transient_model_error,
        on_failure="error",
    )


async def with_model_retry[ReplyT](call: Callable[[], Awaitable[ReplyT]]) -> ReplyT:
    async def attempt(_request: None) -> ReplyT:
        return await call()

    return await model_retry().awrap_model_call(None, attempt)

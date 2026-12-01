from __future__ import annotations

import time
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from deepagents.backends.protocol import BackendProtocol
from deepagents.middleware.summarization import SummarizationMiddleware
from langchain.agents.middleware.types import ModelRequest
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import AnyMessage
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableLambda

from agent.citations.session import get_session_registry
from agent.common import content_to_text
from agent.common.licensed_text import licensed_expansion_off

from .context import current_turn_context
from .middleware.turn import turn_model

TRIGGER_PROMPT_TOKENS = 70_000
KEEP_TOKENS = 30_000
CACHE_TTL_SECONDS = 300
CALLED_AT_KEY = "called_at_unix"
LEDGER_HEADING = "Sources cited before this point (from the source registry, not from the summary):"
MAX_LEDGER_LINES = 60


def _last_answer(messages: Sequence[AnyMessage]) -> AIMessage | None:
    return next((m for m in reversed(messages) if isinstance(m, AIMessage)), None)


def reported_prompt_tokens(messages: Sequence[AnyMessage]) -> int:
    last = _last_answer(messages)
    usage = getattr(last, "usage_metadata", None) or {}
    return int(usage.get("input_tokens") or 0)


def at_turn_start(messages: Sequence[AnyMessage]) -> bool:
    return bool(messages) and isinstance(messages[-1], HumanMessage)


def cache_cold(messages: Sequence[AnyMessage], now: float | None = None) -> bool:
    last = _last_answer(messages)
    called_at = (getattr(last, "response_metadata", None) or {}).get(CALLED_AT_KEY)
    if not isinstance(called_at, int | float):
        return False
    return (now if now is not None else time.time()) - called_at > CACHE_TTL_SECONDS


def turn_boundaries(messages: Sequence[AnyMessage]) -> list[int]:
    return [
        index
        for index, message in enumerate(messages)
        if isinstance(message, HumanMessage)
        and index > 0
        and isinstance(messages[index - 1], AIMessage)
        and not messages[index - 1].tool_calls
    ]


def snapped_to_turn(messages: Sequence[AnyMessage], cutoff: int) -> int:
    return max((index for index in turn_boundaries(messages) if index <= cutoff), default=0)


def source_ledger(messages: Sequence[AnyMessage]) -> str:
    registry = get_session_registry()
    if registry is None:
        return ""
    text = "\n".join(content_to_text(message.content) for message in messages)
    lines: list[str] = []
    for entry in registry.all_sources():
        ref = entry.citation_key or entry.url
        if not ref or (ref not in text and (entry.url or "\0") not in text):
            continue
        lines.append(f"- {ref}: {entry.title or entry.url or ''}".rstrip(": "))
    if not lines:
        return ""
    kept = list(dict.fromkeys(lines))[:MAX_LEDGER_LINES]
    return "\n".join([f"{LEDGER_HEADING} (at most {MAX_LEDGER_LINES})", *kept])


class ChatSummarization(SummarizationMiddleware):
    def __init__(self, boot: BaseChatModel, backend: BackendProtocol) -> None:
        super().__init__(
            model=boot,
            backend=backend,
            trigger=("tokens", TRIGGER_PROMPT_TOKENS),
            keep=("tokens", KEEP_TOKENS),
            trim_tokens_to_summarize=None,
            summarizer=RunnableLambda(self._summarize, afunc=self._asummarize),
        )
        self._boot = boot

    def _summarize(self, messages: list[AnyMessage]) -> str:
        raise NotImplementedError("the chat graph runs async only")

    async def _asummarize(self, messages: list[AnyMessage]) -> str:
        model = turn_model(current_turn_context()) or self._boot
        with licensed_expansion_off():
            reply = await model.ainvoke(self._lc_helper._format_summary_prompt(messages))
        return content_to_text(reply.content)

    @property
    def name(self) -> str:
        return "SummarizationMiddleware"

    def _should_summarize(self, messages: list[AnyMessage], total_tokens: int) -> bool:
        reported = reported_prompt_tokens(messages)
        if reported >= TRIGGER_PROMPT_TOKENS:
            return True
        return reported >= KEEP_TOKENS and at_turn_start(messages) and cache_cold(messages)

    def _determine_cutoff_index(self, messages: list[AnyMessage]) -> int:
        return snapped_to_turn(messages, super()._determine_cutoff_index(messages))

    async def _acreate_summary(self, messages_to_summarize: list[AnyMessage]) -> str:
        summary = await super()._acreate_summary(messages_to_summarize)
        ledger = source_ledger(messages_to_summarize)
        return f"{summary}\n\n{ledger}" if ledger else summary

    async def awrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[Any]]) -> Any:
        async def stamped(inner: ModelRequest) -> Any:
            response = await handler(inner)
            for message in getattr(response, "result", None) or ():
                if isinstance(message, AIMessage):
                    message.response_metadata[CALLED_AT_KEY] = time.time()
            return response

        return await super().awrap_model_call(request, stamped)

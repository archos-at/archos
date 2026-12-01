from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from contextvars import ContextVar
from contextvars import Token
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command

from agent.citations.registry import SourceRegistry
from agent.citations.session import get_session_registry
from agent.common import content_to_text
from agent.core.deep.stack import BuildContext
from agent.core.grounding import tool_result_is_measurement
from agent.core.source_capture import _capture_sources
from agent.core.source_capture import _without_trace_lanes
from agent.knowledge.restricted_use import admit_tool_results

MEASURED_KEY = "measurement_grounded"

_full_results: ContextVar[dict[str, ToolMessage] | None] = ContextVar("deep_full_tool_results", default=None)


def begin_full_results() -> Token:
    return _full_results.set({})


def end_full_results(token: Token) -> None:
    _full_results.reset(token)


def with_full_results(messages: Sequence[Any]) -> list[Any]:
    held = _full_results.get() or {}
    return [
        held.get(message.tool_call_id, message) if isinstance(message, ToolMessage) else message for message in messages
    ]


def is_measured(message: Any) -> bool:
    metadata = getattr(message, "response_metadata", None)
    return isinstance(metadata, dict) and bool(metadata.get(MEASURED_KEY))


class GroundingMiddleware(AgentMiddleware):
    def __init__(self, source_tool_names: frozenset[str] | None = None) -> None:
        super().__init__()
        self._source_tool_names = source_tool_names

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        result = await handler(request)
        names = self._source_tool_names
        if names is None:
            names = frozenset({request.tool.name}) if request.tool is not None else frozenset()
        if isinstance(result, ToolMessage):
            return (await self._grounded([result], names))[0]
        if isinstance(result, Command) and isinstance(result.update, dict):
            messages = result.update.get("messages")
            if isinstance(messages, list) and messages:
                grounded = await self._grounded(messages, names)
                return Command(goto=result.goto, graph=result.graph, update={**result.update, "messages": grounded})
        return result

    async def _grounded(self, messages: list[Any], names: frozenset[str]) -> list[Any]:
        admitted = await admit_tool_results(messages)
        registry = get_session_registry()
        captured = [_captured(message, names, registry) for message in admitted]
        held = _full_results.get()
        if held is not None:
            held.update({m.tool_call_id: m for m in captured if isinstance(m, ToolMessage)})
        return [_without_trace_lanes(message) for message in captured]


def _captured(message: Any, names: frozenset[str], registry: SourceRegistry | None) -> Any:
    if not isinstance(message, ToolMessage) or not message.content or message.status == "error":
        return message
    tool_name = message.name or ""
    content = content_to_text(message.content) if isinstance(message.content, list) else str(message.content)
    if registry is not None:
        _capture_sources(tool_name, content, names, registry, message.artifact)
    if not tool_result_is_measurement(tool_name, content):
        return message
    return message.model_copy(update={"response_metadata": {**message.response_metadata, MEASURED_KEY: True}})


def middleware(build: BuildContext) -> list[Any]:
    names = frozenset(getattr(tool, "name", "") for tool in build.tools) or None
    return [GroundingMiddleware(names)]

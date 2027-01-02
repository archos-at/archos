from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from contextvars import ContextVar
from contextvars import Token
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command

from agent.citations.entries import SourceEntry
from agent.citations.entries import is_look_place
from agent.citations.entries import is_look_tool
from agent.citations.extraction import extract_sources_from_tool_result
from agent.citations.passage_ids import label_passages
from agent.citations.registry import SourceRegistry
from agent.citations.session import get_session_registry
from agent.citations.session import record_turn_capture
from agent.citations.session import set_session_registry
from agent.common import content_to_text
from agent.common import nested_calls
from agent.common.data_sources import source_id_for_call
from agent.common.door_operations import CALL_ARGUMENTS
from agent.common.door_operations import handle_of
from agent.common.door_operations import tool_calls_by_id
from agent.common.grounding_block import get_grounding_block
from agent.common.grounding_block import record_grounding_block
from agent.common.nested_calls import Grounded
from agent.common.tool_calls import FILESYSTEM_READ_TOOLS
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import facts_of
from agent.common.tool_facts import file_links_of
from agent.common.tool_facts import links_of
from agent.common.tool_facts import with_facts
from agent.common.tool_facts import without_citations
from agent.core.deep.stack import BuildContext
from agent.knowledge.restricted_use import admit_tool_results

logger = logging.getLogger(__name__)


@dataclass
class _Held:
    full: dict[str, ToolMessage] = field(default_factory=dict)
    nested: dict[str, list[ToolMessage]] = field(default_factory=dict)


_held: ContextVar[_Held | None] = ContextVar("deep_full_tool_results", default=None)


def begin_full_results() -> Token:
    return _held.set(_Held())


def end_full_results(token: Token) -> None:
    _held.reset(token)


def with_full_results(messages: Sequence[Any]) -> list[Any]:
    held = _held.get() or _Held()
    out: list[Any] = []
    for message in messages:
        if not isinstance(message, ToolMessage):
            out.append(message)
            continue
        out.append(held.full.get(message.tool_call_id, message))
        out.extend(held.nested.get(message.tool_call_id, ()))
    return out


def with_result_replaced(message: ToolMessage) -> ToolMessage:
    held = _held.get()
    if held is not None:
        held.full[message.tool_call_id] = message
    return _kept(message)


def hold_delegated(messages: Sequence[Any]) -> list[ToolMessage]:
    """What a subagent read, whole and each with the arguments it was asked with."""
    calls = tool_calls_by_id(messages)
    read = [message for message in with_full_results(messages) if isinstance(message, ToolMessage)]
    return [_with_arguments(message, calls.get(message.tool_call_id)) for message in read]


def _with_arguments(message: ToolMessage, call: Mapping[str, Any] | None) -> ToolMessage:
    if call is None:
        return message
    return message.model_copy(
        update={"additional_kwargs": {**message.additional_kwargs, CALL_ARGUMENTS: call.get("args") or {}}}
    )


def keep_delegated(call_id: str, read: Sequence[ToolMessage]) -> None:
    held = _held.get()
    if held is not None:
        held.nested[call_id] = list(read)


def is_measured(message: Any) -> bool:
    return facts_of(message).measured


def _stated(message: Any, facts: ToolFacts) -> Any:
    if not isinstance(message, ToolMessage):
        return message
    return message.model_copy(update={"artifact": with_facts(message.artifact, facts)})


def _kept(message: Any) -> Any:
    if not isinstance(message, ToolMessage):
        return message
    return message.model_copy(update={"artifact": without_citations(message.artifact)})


class GroundingMiddleware(AgentMiddleware):
    def __init__(self, source_tool_names: frozenset[str] | None = None) -> None:
        super().__init__()
        self._source_tool_names = source_tool_names

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        _hand_over_links(request.messages)
        return await handler(request)

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        names = self._source_tool_names
        if names is None:
            names = frozenset({request.tool.name}) if request.tool is not None else frozenset()
        nested = _Nested(self, self._source_tool_names, str(request.tool_call.get("id") or ""))
        try:
            with nested_calls.grounding(nested.ground), collecting_facts() as facts:
                result = await handler(request)
        finally:
            nested.keep(str(request.tool_call.get("id") or ""))
        asked = str(request.tool_call.get("name") or "")
        handle = handle_of(asked, request.tool_call.get("args"))
        handles = {asked: handle} if handle != asked else {}
        if isinstance(result, ToolMessage):
            return (await self._grounded([_stated(result, facts)], names, handles))[0]
        if isinstance(result, Command) and isinstance(result.update, dict):
            messages = result.update.get("messages")
            if isinstance(messages, list) and messages:
                grounded = await self._grounded([_stated(m, facts) for m in messages], names, handles)
                return Command(goto=result.goto, graph=result.graph, update={**result.update, "messages": grounded})
        return result

    async def _grounded(self, messages: list[Any], names: frozenset[str], handles: Mapping[str, str]) -> list[Any]:
        admitted = await admit_tool_results(messages)
        registry = get_session_registry()
        captured = [_captured(message, names, registry, handles) for message in admitted]
        held = _held.get()
        if held is not None:
            held.full.update({m.tool_call_id: m for m in captured if isinstance(m, ToolMessage)})
        return [_kept(message) for message in captured]

    async def ground_nested(
        self, message: ToolMessage, names: frozenset[str], handles: Mapping[str, str] | None = None
    ) -> Grounded:
        (admitted,) = await admit_tool_results([message])
        _hand_over_links([admitted])
        registry = get_session_registry()
        labelled = _captured_sources(admitted, names, registry, handles or {})
        shown = _labelled(admitted, labelled)
        cited = tuple(_cite_as(source, passage_id) for source, passage_id in labelled)
        return Grounded(shown.content, cited, admitted.artifact)


def _hand_over_links(messages: Sequence[Any]) -> None:
    registry = get_session_registry()
    if registry is not None:
        registry.handed_links.add([url for message in messages for url in links_of(message)])
        registry.handed_links.add_files([url for message in messages for url in file_links_of(message)])


@dataclass
class _Nested:
    middleware: GroundingMiddleware
    names: frozenset[str] | None
    parent_id: str
    results: list[ToolMessage] = field(default_factory=list)

    async def ground(self, name: str, text: str, artifact: Any, args: Any = None) -> Grounded:
        call_id = f"{self.parent_id}:{len(self.results) + 1}"
        asked = {CALL_ARGUMENTS: args} if isinstance(args, dict) else {}
        message = ToolMessage(content=text, name=name, tool_call_id=call_id, artifact=artifact, additional_kwargs=asked)
        names = self.names if self.names is not None else frozenset({name})
        handle = handle_of(name, args)
        grounded = await self.middleware.ground_nested(message, names, {name: handle} if handle != name else None)
        self.results.append(message.model_copy(update={"content": grounded.text, "artifact": grounded.artifact}))
        return grounded

    def keep(self, parent_id: str) -> None:
        held = _held.get()
        if held is not None and self.results:
            held.nested[parent_id] = list(self.results)


def _cite_as(source: SourceEntry, passage_id: str | None = None) -> str:
    if source.citation_key:
        label = source.citation_key
    else:
        label = f"{source.title} - {source.url}" if source.title else str(source.url or "")
    return f"[{passage_id}] {label}" if passage_id else label


Labelled = list[tuple[SourceEntry, str | None]]


def _captured_sources(
    message: Any, names: frozenset[str], registry: SourceRegistry | None, handles: Mapping[str, str]
) -> Labelled:
    if not isinstance(message, ToolMessage) or not message.content or message.status == "error" or registry is None:
        return []
    content = content_to_text(message.content) if isinstance(message.content, list) else str(message.content)
    bound_as = message.name or ""
    return _capture_sources(
        handles.get(bound_as, bound_as), content, names, registry, message.artifact, bound_as=bound_as
    )


def _captured(message: Any, names: frozenset[str], registry: SourceRegistry | None, handles: Mapping[str, str]) -> Any:
    return _labelled(message, _captured_sources(message, names, registry, handles))


def _labelled(message: Any, labelled: Labelled) -> Any:
    if not isinstance(message, ToolMessage) or not any(passage_id for _source, passage_id in labelled):
        return message
    if isinstance(message.content, str):
        shown = label_passages(message.content, labelled)
        if (block := get_grounding_block(message.content)) is not None:
            record_grounding_block(block, shown)
        return message.model_copy(update={"content": shown})
    texts = [i for i, block in enumerate(message.content) if isinstance(block, dict) and block.get("type") == "text"]
    if len(texts) != 1:
        return message
    blocks = list(message.content)
    block = blocks[texts[0]]
    blocks[texts[0]] = {**block, "text": label_passages(str(block.get("text") or ""), labelled)}
    return message.model_copy(update={"content": blocks})


def _capture_sources(
    tool_name: str,
    content: str,
    source_tool_names: frozenset[str],
    registry: SourceRegistry,
    artifact: Any,
    bound_as: str,
) -> Labelled:
    if bound_as not in source_tool_names:
        return []
    if source_id_for_call(tool_name) is None and not is_look_tool(tool_name):
        logger.debug("[CitationRegistry] Skipping non-data-source tool result from %s", tool_name)
        return []
    sources = extract_sources_from_tool_result(tool_name, content, artifact=artifact)
    labelled = [(source, registry.add_passage(source)) for source in sources]
    record_turn_capture([source for source in sources if not is_look_place(source)])
    if sources:
        logger.info(
            "[CitationRegistry] Captured %d source(s) from %s: %s",
            len(sources),
            tool_name,
            [s.url or s.citation_key for s in sources],
        )
    return labelled


def bind_registry() -> tuple[SourceRegistry, Any]:
    registry = get_session_registry()
    if registry is not None:
        return registry.for_turn(), None
    registry = SourceRegistry()
    return registry, set_session_registry(registry)


def source_tool_names(build: BuildContext) -> frozenset[str] | None:
    bound = frozenset(getattr(tool, "name", "") for tool in build.tools)
    return bound | FILESYSTEM_READ_TOOLS if bound else None


def middleware(build: BuildContext) -> list[Any]:
    return [GroundingMiddleware(source_tool_names(build))]

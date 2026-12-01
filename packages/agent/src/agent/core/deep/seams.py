from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any
from typing import Protocol

from langchain_core.messages import BaseMessageChunk
from langgraph.types import Command
from langgraph.types import Interrupt

from agent.common.wire_v2 import EventBody

from .context import ChatTurnContext


class AnswerSink(Protocol):
    def chunk(self, message: BaseMessageChunk, metadata: Mapping[str, Any]) -> Iterable[EventBody]: ...

    def finish(self) -> Iterable[EventBody]: ...


class AnswerSinkFactory(Protocol):
    def __call__(self, context: ChatTurnContext) -> AnswerSink: ...


class InterruptBridge(Protocol):
    async def resume(self, interrupts: Sequence[Interrupt], context: ChatTurnContext) -> Command | None: ...


class MemoryFilesRenderer(Protocol):
    def __call__(self, context: ChatTurnContext) -> Mapping[str, str]: ...


class SilentAnswer:
    def chunk(self, message: BaseMessageChunk, metadata: Mapping[str, Any]) -> Iterable[EventBody]:
        return ()

    def finish(self) -> Iterable[EventBody]:
        return ()


def silent_answer(context: ChatTurnContext) -> AnswerSink:
    return SilentAnswer()


class UnansweredInterrupts:
    async def resume(self, interrupts: Sequence[Interrupt], context: ChatTurnContext) -> Command | None:
        return None


def no_memory_files(context: ChatTurnContext) -> Mapping[str, str]:
    return {}

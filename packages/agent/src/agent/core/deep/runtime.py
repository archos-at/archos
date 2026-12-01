from __future__ import annotations

from collections.abc import Iterator
from collections.abc import Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common import LLMProvider


@dataclass(frozen=True)
class DeepTurn:
    conversation_id: str | None
    provider: LLMProvider
    drafts: Any = None
    skills: Any = None
    memory_files: Mapping[str, str] = field(default_factory=dict)
    disabled_sources: frozenset[str] = frozenset()
    out_of_scope: Mapping[str, str] = field(default_factory=dict)
    static_prompt: str = ""


_TURN: ContextVar[DeepTurn | None] = ContextVar("deep_chat_turn", default=None)


def current_deep_turn() -> DeepTurn | None:
    return _TURN.get()


def on_deep_turn() -> bool:
    return _TURN.get() is not None


@contextmanager
def bound_deep_turn(turn: DeepTurn) -> Iterator[DeepTurn]:
    token = _TURN.set(turn)
    try:
        yield turn
    finally:
        _TURN.reset(token)

from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

Refusal = Callable[[str, Any], str | None]


@dataclass(frozen=True)
class Grounded:
    text: str
    sources: tuple[str, ...] = ()
    artifact: Any = None


Grounder = Callable[[str, str, Any, Any], Awaitable[Grounded]]

_refusal: ContextVar[Refusal | None] = ContextVar("nested_call_refusal", default=None)
_grounder: ContextVar[Grounder | None] = ContextVar("nested_call_grounder", default=None)


@contextmanager
def refusing(refusal: Refusal) -> Iterator[None]:
    token = _refusal.set(refusal)
    try:
        yield
    finally:
        _refusal.reset(token)


@contextmanager
def grounding(grounder: Grounder) -> Iterator[None]:
    token = _grounder.set(grounder)
    try:
        yield
    finally:
        _grounder.reset(token)


def refusal_of(name: str, args: Any) -> str | None:
    refusal = _refusal.get()
    return refusal(name, args) if refusal is not None else None


async def ground(name: str, text: str, artifact: Any = None, args: Any = None) -> Grounded:
    grounder = _grounder.get()
    return await grounder(name, text, artifact, args) if grounder is not None else Grounded(text, artifact=artifact)

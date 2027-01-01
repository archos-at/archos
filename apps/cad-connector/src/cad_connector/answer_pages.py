import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from cad_connector.wire import RESULT_BYTES, CallFailed

PAGE_BYTES = RESULT_BYTES * 3 // 4
ANSWERS_KEPT = 4


@dataclass(frozen=True)
class AnswerPage:
    content: dict
    token: str | None


@dataclass(frozen=True)
class _Rest:
    command: str
    around: Mapping[str, Any]
    name: str
    items: Sequence[Any]
    start: int


@dataclass
class AnswerPages:
    """The longest list of an answer in parts that can be sent; what is left waits here for its token."""

    rests: dict[str, _Rest] = field(default_factory=dict)

    def first(self, command: str, content: Mapping[str, Any]) -> AnswerPage:
        if _size(content) <= PAGE_BYTES:
            return AnswerPage(dict(content), None)
        sizes = {name: _size(value) for name, value in content.items() if isinstance(value, list)}
        if not sizes:
            return AnswerPage(dict(content), None)
        name = max(sizes, key=sizes.__getitem__)
        return self._page(_Rest(command, {**content, name: []}, name, content[name], 0))

    def following(self, command: str, token: str) -> AnswerPage:
        rest = self.rests.get(token)
        if rest is None or rest.command != command:
            raise CallFailed("invalid", "This page_token is no longer kept. Ask again without it.")
        return self._page(rest)

    def _page(self, rest: _Rest) -> AnswerPage:
        room, end = PAGE_BYTES - _size(rest.around), rest.start
        while end < len(rest.items) and (end == rest.start or room >= _size(rest.items[end])):
            room -= _size(rest.items[end]) + len(", ")
            end += 1
        goes_on = end < len(rest.items)
        token = self._keep(_Rest(rest.command, rest.around, rest.name, rest.items, end)) if goes_on else None
        shown = {"total": len(rest.items), "returned": end - rest.start, "truncated": goes_on}
        return AnswerPage({**rest.around, rest.name: rest.items[rest.start : end], "pagination": shown}, token)

    def _keep(self, rest: _Rest) -> str:
        token = uuid4().hex
        self.rests[token] = rest
        while len(self.rests) > ANSWERS_KEPT:
            del self.rests[next(iter(self.rests))]
        return token


def _size(value: Any) -> int:
    return len(json.dumps(value, ensure_ascii=False).encode())

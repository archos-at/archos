from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Literal

from agent.common.wire_action import ActionFailure


@dataclass(frozen=True)
class SettledRow:
    status: Literal["ok", "empty", "error"]
    failure: ActionFailure | None = None


_noted: ContextVar[list[SettledRow] | None] = ContextVar("noted_settled_rows", default=None)


@contextmanager
def noting_settled_rows() -> Iterator[list[SettledRow]]:
    rows: list[SettledRow] = []
    token = _noted.set(rows)
    try:
        yield rows
    finally:
        _noted.reset(token)


def note_settled(row: SettledRow) -> None:
    rows = _noted.get()
    if rows is not None:
        rows.append(row)

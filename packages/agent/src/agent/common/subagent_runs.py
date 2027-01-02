from __future__ import annotations

import asyncio
import contextvars
from collections.abc import Coroutine
from typing import Any


class SubagentRuns:
    """The subagents of one turn: what each looks into, and the handle that stops one without the others."""

    def __init__(self) -> None:
        self._titles: dict[str, str] = {}
        self._tasks: dict[str, asyncio.Task[Any]] = {}
        self._stopped: set[str] = set()
        self.in_turn = asyncio.Lock()

    def title(self, run_id: str) -> str | None:
        return self._titles.get(run_id)

    async def run[T](self, run_id: str, title: str, work: Coroutine[Any, Any, T]) -> T | None:
        """What the work answers, or None once the person stopped it. The turn's own cancellation passes through."""
        self._titles[run_id] = title
        task = self._tasks[run_id] = asyncio.create_task(work, name=f"subagent {run_id}")
        try:
            return await task
        except asyncio.CancelledError:
            turn = asyncio.current_task()
            if run_id not in self._stopped or (turn is not None and turn.cancelling()):
                raise
            return None
        finally:
            del self._tasks[run_id]

    def stop(self, run_id: str) -> bool:
        task = self._tasks.get(run_id)
        if task is None or task.done():
            return False
        self._stopped.add(run_id)
        return task.cancel()


_RUNS: contextvars.ContextVar[SubagentRuns | None] = contextvars.ContextVar("subagent_runs", default=None)


def bind_subagent_runs(runs: SubagentRuns) -> contextvars.Token[SubagentRuns | None]:
    return _RUNS.set(runs)


def unbind_subagent_runs(token: contextvars.Token[SubagentRuns | None]) -> None:
    _RUNS.reset(token)


def current_subagent_runs() -> SubagentRuns:
    return _RUNS.get() or SubagentRuns()

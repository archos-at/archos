from __future__ import annotations

import contextlib
import logging
from collections import Counter
from collections.abc import AsyncIterator
from collections.abc import Awaitable
from collections.abc import Callable

logger = logging.getLogger(__name__)

WriteLines = Callable[[str, list[str]], Awaitable[None]]


class ColleagueLines:
    def __init__(self, write: WriteLines) -> None:
        self._write = write
        self._turns: Counter[str] = Counter()
        self._held: dict[str, list[str]] = {}

    async def add(self, thread: str, text: str) -> None:
        if self._turns[thread]:
            self._held.setdefault(thread, []).append(text)
            return
        await self._write(thread, [text])

    @contextlib.asynccontextmanager
    async def held_for_turn(self, thread: str) -> AsyncIterator[None]:
        self._turns[thread] += 1
        try:
            yield
        finally:
            await self._release(thread)

    async def _release(self, thread: str) -> None:
        try:
            while self._turns[thread] == 1 and (lines := self._held.pop(thread, None)):
                await self._write(thread, lines)
        except Exception:  # noqa: BLE001 - the answer is out; the line stays in the chat for people
            logger.warning("Could not append the colleagues' lines of thread %s", thread, exc_info=True)
        finally:
            self._turns[thread] -= 1
            if not self._turns[thread]:
                del self._turns[thread]

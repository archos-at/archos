from __future__ import annotations

import asyncio
import contextvars
import json
import logging
import threading
import time
from collections import OrderedDict
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from opentelemetry import metrics

from agent_host.internal_api import MessageWrite
from agent_host.internal_api import SaveOutcome
from agent_host.internal_api import post_internal_turn_steps
from agent_host.internal_api import send_message_write

logger = logging.getLogger(__name__)

LATE_ANSWERS = "chat.late_answers"

KEEP_SECONDS = 15 * 60.0
MAX_ANSWERS = 200
MAX_BYTES = 20_000_000
RETRY_DELAYS_SECONDS = (2.0, 5.0, 10.0, 20.0, 40.0, 60.0)
SENDS_AT_ONCE = 10

_WORTH_WAITING_FOR = frozenset({SaveOutcome.NOT_CREATED, SaveOutcome.UNAVAILABLE})


@dataclass(frozen=True)
class TurnSteps:
    turn_id: str
    frames: Sequence[dict[str, Any]]


@dataclass(frozen=True)
class _Stored:
    write: bytes
    steps: bytes

    @property
    def size(self) -> int:
        return len(self.write) + len(self.steps)


@dataclass(eq=False)
class _Kept:
    conversation_id: str
    message_id: str
    stored: _Stored
    since: float
    wake: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task[None] | None = None


class _Settled:
    def __init__(self) -> None:
        self._counter: metrics.Counter | None = None
        self._lock = threading.Lock()

    def add(self, outcome: str) -> None:
        with self._lock:
            if self._counter is None:
                self._counter = metrics.get_meter("agent_host.late_answers").create_counter(
                    LATE_ANSWERS, description="Finished answers whose first save failed, by how it ended"
                )
        self._counter.add(1, {"outcome": outcome})


_settled = _Settled()


def _packed(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


async def _save_once(write: MessageWrite) -> SaveOutcome:
    return await send_message_write(write, delays=())


async def _send_steps(write: MessageWrite, steps: TurnSteps) -> None:
    await post_internal_turn_steps(
        write.conversation_id, write.organization_id, steps.turn_id, steps.frames, retry_not_found=True
    )


class LateAnswers:
    def __init__(
        self,
        *,
        keep_seconds: float = KEEP_SECONDS,
        max_answers: int = MAX_ANSWERS,
        max_bytes: int = MAX_BYTES,
        delays: Sequence[float] = RETRY_DELAYS_SECONDS,
        save: Callable[[MessageWrite], Awaitable[SaveOutcome]] = _save_once,
        send_steps: Callable[[MessageWrite, TurnSteps], Awaitable[None]] = _send_steps,
    ) -> None:
        self._keep_seconds = keep_seconds
        self._max_answers = max_answers
        self._max_bytes = max_bytes
        self._delays = tuple(delays)
        self._save = save
        self._send_steps = send_steps
        self._kept: OrderedDict[str, _Kept] = OrderedDict()
        self._tasks: set[asyncio.Task[None]] = set()
        self._sending = asyncio.Semaphore(SENDS_AT_ONCE)
        self._closing = False
        self.bytes_held = 0

    def __len__(self) -> int:
        return len(self._kept)

    def keep(self, write: MessageWrite, steps: TurnSteps | None, outcome: SaveOutcome) -> None:
        if outcome not in _WORTH_WAITING_FOR:
            self._report(write.conversation_id, write.message_id, outcome, 0.0)
            return
        if self._closing:
            self._report(write.conversation_id, write.message_id, "shutdown", 0.0)
            return
        if write.message_id in self._kept:
            return
        stored = _Stored(
            write=_packed(write.as_json()),
            steps=_packed({"turn_id": steps.turn_id, "frames": list(steps.frames)}) if steps is not None else b"",
        )
        if stored.size > self._max_bytes:
            self._report(write.conversation_id, write.message_id, "full", 0.0)
            return
        while len(self._kept) >= self._max_answers or self.bytes_held + stored.size > self._max_bytes:
            self._give_up(next(iter(self._kept.values())), "full")
        kept = _Kept(write.conversation_id, write.message_id, stored, since=time.monotonic())
        self._kept[kept.message_id] = kept
        self.bytes_held += stored.size
        kept.task = asyncio.get_running_loop().create_task(self._retry(kept), context=contextvars.Context())
        self._tasks.add(kept.task)
        kept.task.add_done_callback(self._tasks.discard)
        logger.info(
            "Answer %s of conversation %s waits to be saved: %s", kept.message_id, kept.conversation_id, outcome
        )

    async def drain(self, timeout: float) -> None:
        self._closing = True
        for kept in self._kept.values():
            kept.wake.set()
        if self._tasks:
            logger.info("One last try for %d waiting answer(s), up to %.0fs", len(self._kept), timeout)
            await asyncio.wait(set(self._tasks), timeout=timeout)
        for kept in list(self._kept.values()):
            self._give_up(kept, "shutdown")

    async def _retry(self, kept: _Kept) -> None:
        attempt = 0
        while True:
            left = self._keep_seconds - self._age(kept)
            await self._pause(kept, min(self._delays[min(attempt, len(self._delays) - 1)], max(left, 0.0)))
            attempt += 1
            last = self._closing or self._age(kept) >= self._keep_seconds
            outcome = await self._try(kept)
            if self._kept.get(kept.message_id) is not kept or self._settled(kept, outcome, last=last):
                break
        if outcome is SaveOutcome.SAVED and kept.stored.steps:
            await self._send_steps(self._write_of(kept), TurnSteps(**json.loads(kept.stored.steps)))

    def _settled(self, kept: _Kept, outcome: SaveOutcome, *, last: bool) -> bool:
        if outcome is SaveOutcome.SAVED:
            self._forget(kept)
            self._report(kept.conversation_id, kept.message_id, outcome, self._age(kept))
            return True
        if outcome not in _WORTH_WAITING_FOR:
            self._give_up(kept, outcome)
            return True
        if last:
            self._give_up(kept, "shutdown" if self._closing else "time_over")
        return last

    async def _try(self, kept: _Kept) -> SaveOutcome:
        async with self._sending:
            try:
                return await self._save(self._write_of(kept))
            except Exception:  # noqa: BLE001 - one failed try is what the next one is for
                logger.warning("A late save of answer %s failed", kept.message_id, exc_info=True)
                return SaveOutcome.UNAVAILABLE

    @staticmethod
    def _write_of(kept: _Kept) -> MessageWrite:
        return MessageWrite.from_json(json.loads(kept.stored.write))

    @staticmethod
    async def _pause(kept: _Kept, seconds: float) -> None:
        try:
            await asyncio.wait_for(kept.wake.wait(), timeout=seconds)
        except TimeoutError:
            return

    @staticmethod
    def _age(kept: _Kept) -> float:
        return time.monotonic() - kept.since

    def _forget(self, kept: _Kept) -> None:
        if self._kept.pop(kept.message_id, None) is not None:
            self.bytes_held -= kept.stored.size

    def _give_up(self, kept: _Kept, reason: str) -> None:
        self._forget(kept)
        if kept.task is not None and kept.task is not asyncio.current_task():
            kept.task.cancel()
        self._report(kept.conversation_id, kept.message_id, reason, self._age(kept))

    @staticmethod
    def _report(conversation_id: str, message_id: str, outcome: str, waited: float) -> None:
        _settled.add(str(outcome))
        if outcome == SaveOutcome.SAVED:
            logger.info("Answer %s of conversation %s was saved after %.0fs", message_id, conversation_id, waited)
            return
        logger.warning(
            "Answer %s of conversation %s is given up after %.0fs: %s", message_id, conversation_id, waited, outcome
        )


_late_answers: LateAnswers | None = None


def late_answers() -> LateAnswers:
    global _late_answers
    if _late_answers is None:
        _late_answers = LateAnswers()
    return _late_answers


def reset_late_answers_for_tests() -> None:
    global _late_answers
    _late_answers = None

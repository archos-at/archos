from __future__ import annotations

import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

WRAP_UP_SHARE = 0.2


def _now() -> float:
    return time.monotonic()


@dataclass(frozen=True)
class TurnClock:
    seconds: float
    ends_at: float

    @property
    def wrap_up_seconds(self) -> float:
        return self.seconds * WRAP_UP_SHARE

    def left(self) -> float:
        return self.ends_at - _now()

    def spent(self) -> float:
        return self.seconds - self.left()

    def wrap_up_due(self) -> bool:
        return self.left() <= self.wrap_up_seconds

    def left_for_lookups(self) -> float:
        return self.left() - self.wrap_up_seconds / 2

    def left_for_changes(self) -> float:
        return self.left() - self.wrap_up_seconds / 4


_clock: ContextVar[TurnClock | None] = ContextVar("turn_clock", default=None)


@contextmanager
def running(seconds: float) -> Iterator[None]:
    bound = _clock.set(TurnClock(seconds, _now() + seconds) if seconds > 0 else None)
    try:
        yield
    finally:
        _clock.reset(bound)


def current() -> TurnClock | None:
    return _clock.get()


def time_line() -> str | None:
    clock = current()
    if clock is None:
        return None
    total = round(clock.seconds / 60)
    research = int((clock.seconds - clock.wrap_up_seconds) // 60)
    stop = int((clock.seconds - clock.wrap_up_seconds / 2) // 60)
    return (
        f"Time: this turn has {total} minutes. After {research} of them you are asked for the answer, and anything "
        f"still being looked up at minute {stop} is stopped. Do what the answer hangs on first."
    )

import time
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass
class Phases:
    """Where the time of a call went, in the order it was spent; what no phase claims stands as `rest`."""

    started: float = field(default_factory=time.monotonic)
    seconds: Counter[str] = field(default_factory=Counter)
    commands: int = 0
    queued: float = 0.0

    @contextmanager
    def timed(self, name: str) -> Iterator[None]:
        since = time.monotonic()
        try:
            yield
        finally:
            self.seconds[name] += time.monotonic() - since

    def told(self) -> str:
        rest = time.monotonic() - self.started - self.seconds.total()
        spent = {**self.seconds, "rest": rest}
        parts = [f"{name} {seconds * 1000:.0f}" for name, seconds in spent.items()]
        return f"{', '.join(parts)}; {self.commands} commands, {self.queued * 1000:.0f} ms queued"


current: ContextVar[Phases | None] = ContextVar("phases", default=None)


@contextmanager
def measuring() -> Iterator[Phases]:
    phases = Phases()
    before = current.set(phases)
    try:
        yield phases
    finally:
        current.reset(before)


@contextmanager
def phase(name: str) -> Iterator[None]:
    phases = current.get()
    if phases is None:
        yield
        return
    with phases.timed(name):
        yield


def sent_after(queued: float) -> None:
    if phases := current.get():
        phases.commands += 1
        phases.queued += queued

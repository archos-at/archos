from __future__ import annotations

import threading
import time
from collections import OrderedDict
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from .reader import Archive
from .reader import open_archive
from .remote_file import ArchiveParts
from .remote_file import RangeFile

MAX_OPEN = 2
IDLE_SECONDS = 300
JANITOR_SECONDS = 60


@dataclass
class _Open:
    archive: Archive
    file: RangeFile
    used_at: float
    holders: int = 0


_open: OrderedDict[ArchiveParts, _Open] = OrderedDict()
_lock = threading.Lock()
_janitor: threading.Thread | None = None


@contextmanager
def use_archive(parts: ArchiveParts) -> Iterator[Archive]:
    entry = _acquire(parts)
    try:
        with entry.archive.lock:
            entry.file.clear_error()
            yield entry.archive
    finally:
        _release(entry)


def reset_open_archives() -> None:
    with _lock:
        entries = list(_open.values())
        _open.clear()
    for entry in entries:
        entry.archive.close()


def _acquire(parts: ArchiveParts) -> _Open:
    cached = _hold_cached(parts)
    if cached is not None:
        return cached
    remote = RangeFile(parts)
    opened = _Open(archive=open_archive(remote), file=remote, used_at=time.monotonic(), holders=1)
    with _lock:
        raced = _open.get(parts)
        if raced is not None:
            raced.holders += 1
        else:
            _open[parts] = opened
        closable = _evict_over_capacity()
    _ensure_janitor()
    if raced is not None:
        opened.archive.close()
    for stale in closable:
        stale.archive.close()
    return raced or opened


def _hold_cached(parts: ArchiveParts) -> _Open | None:
    with _lock:
        entry = _open.get(parts)
        if entry is None:
            return None
        entry.holders += 1
        _open.move_to_end(parts)
        return entry


def _release(entry: _Open) -> None:
    with _lock:
        entry.holders -= 1
        entry.used_at = time.monotonic()


def _evict_over_capacity() -> list[_Open]:
    closable: list[_Open] = []
    for key in list(_open):
        if len(_open) <= MAX_OPEN:
            break
        entry = _open[key]
        if entry.holders:
            continue
        del _open[key]
        closable.append(entry)
    return closable


def _close_idle(now: float) -> None:
    with _lock:
        idle = [key for key, entry in _open.items() if not entry.holders and now - entry.used_at > IDLE_SECONDS]
        entries = [_open.pop(key) for key in idle]
    for entry in entries:
        entry.archive.close()


def _ensure_janitor() -> None:
    global _janitor
    with _lock:
        if _janitor is not None and _janitor.is_alive():
            return
        _janitor = threading.Thread(target=_sweep_forever, name="mail-archive-janitor", daemon=True)
        _janitor.start()


def _sweep_forever() -> None:
    while True:
        time.sleep(JANITOR_SECONDS)
        _close_idle(time.monotonic())

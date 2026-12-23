from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path

import psutil

WORKER_BYTES = 5 * 2**30 // 4
CGROUP_ROOT = Path("/sys/fs/cgroup")
OWN_CGROUP = Path("/proc/self/cgroup")
LIMITS = ("memory.high", "memory.max")


def workers_for(cpus: int, free_bytes: int, worker_bytes: int = WORKER_BYTES) -> int:
    return max(1, min(cpus, free_bytes // worker_bytes))


def _number(path: Path) -> int | None:
    try:
        value = path.read_text().strip()
    except OSError:
        return None
    return int(value) if value.isdigit() else None


def cgroup_headroom(root: Path = CGROUP_ROOT, membership: Path = OWN_CGROUP) -> int | None:
    try:
        own = root / membership.read_text().strip().partition("::")[2].lstrip("/")
    except OSError:
        return None
    groups = [group for group in (own, *own.parents) if group.is_relative_to(root)]
    rooms = [
        max(0, limit - (_number(group / "memory.current") or 0))
        for group in groups
        for name in LIMITS
        if (limit := _number(group / name)) is not None
    ]
    return min(rooms, default=None)


def free_memory() -> int:
    available = psutil.virtual_memory().available
    room = cgroup_headroom()
    return available if room is None else min(available, room)


def auto_workers(numprocesses: str, environ: Mapping[str, str]) -> int | None:
    if environ.get("CI"):
        return None
    requested = environ.get("PYTEST_XDIST_AUTO_NUM_WORKERS", "")
    cpus = int(requested) if requested.isdigit() else psutil.cpu_count(logical=numprocesses == "logical") or 1
    return workers_for(cpus, free_memory())

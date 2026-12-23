from __future__ import annotations

from collections.abc import Mapping

import psutil

WORKER_BYTES = 5 * 2**30 // 4


def workers_for(cpus: int, free_bytes: int, worker_bytes: int = WORKER_BYTES) -> int:
    return max(1, min(cpus, free_bytes // worker_bytes))


def free_memory() -> int:
    return psutil.virtual_memory().available


def auto_workers(numprocesses: str, environ: Mapping[str, str]) -> int | None:
    if environ.get("CI"):
        return None
    requested = environ.get("PYTEST_XDIST_AUTO_NUM_WORKERS", "")
    if requested.isdigit() and int(requested) == 0:
        return 0
    cpus = (
        int(requested)
        if requested.isdigit()
        else psutil.cpu_count(logical=numprocesses == "logical") or psutil.cpu_count()
    )
    return workers_for(cpus or 1, free_memory())

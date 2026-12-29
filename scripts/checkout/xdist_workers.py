from __future__ import annotations

from collections.abc import Mapping

import psutil

FASTEST_WORKERS = 8
WORKER_BYTES = 3 * 2**30 // 2
FASTEST_BESIDE_THE_UI = 4
WORKER_BYTES_BESIDE_THE_UI = 2**30


def workers_for(cpus: int, free_bytes: int, worker_bytes: int = WORKER_BYTES) -> int:
    return max(1, min(cpus, FASTEST_WORKERS, free_bytes // worker_bytes))


def workers_beside_the_ui(cpus: int, free_bytes: int) -> int:
    return min(FASTEST_BESIDE_THE_UI, workers_for(cpus // 2, free_bytes // 2, WORKER_BYTES_BESIDE_THE_UI))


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

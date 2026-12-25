"""What one worker of a test run worked out, for the run's other workers."""

from __future__ import annotations

import fcntl
import hashlib
import pickle
from collections.abc import Callable
from collections.abc import Iterator
from pathlib import Path

import pytest

_shelf_of_this_run: Path | None = None


@pytest.fixture(scope="session", autouse=True)
def results_shared_between_workers(
    request: pytest.FixtureRequest, tmp_path_factory: pytest.TempPathFactory
) -> Iterator[None]:
    global _shelf_of_this_run
    if hasattr(request.config, "workerinput"):
        _shelf_of_this_run = tmp_path_factory.getbasetemp().parent
    yield
    _shelf_of_this_run = None


def worked_out_once[R](name: str, work: Callable[[], R]) -> R:
    if _shelf_of_this_run is None:
        return work()
    place = _shelf_of_this_run / f"shared-{hashlib.sha256(name.encode()).hexdigest()}"
    with place.with_suffix(".lock").open("w") as one_at_a_time:
        fcntl.flock(one_at_a_time, fcntl.LOCK_EX)
        if place.exists():
            return pickle.loads(place.read_bytes())
        result = work()
        unfinished = place.with_suffix(".part")
        unfinished.write_bytes(pickle.dumps(result))
        unfinished.replace(place)
        return result

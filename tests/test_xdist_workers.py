from __future__ import annotations

from pathlib import Path

import pytest
import xdist_workers

GIB = 2**30


def cgroup(tmp_path: Path, limits: dict[str, dict[str, str]]) -> tuple[Path, Path]:
    root = tmp_path / "cgroup"
    for group, files in limits.items():
        directory = root / group
        directory.mkdir(parents=True, exist_ok=True)
        for name, value in files.items():
            (directory / name).write_text(value + "\n")
    membership = tmp_path / "membership"
    membership.write_text(f"0::/{max(limits, key=len)}\n")
    return root, membership


def test_a_machine_with_more_threads_than_memory_runs_as_many_workers_as_fit() -> None:
    assert xdist_workers.workers_for(cpus=28, free_bytes=10 * GIB) == 8


def test_memory_never_raises_the_count_past_the_cpus() -> None:
    assert xdist_workers.workers_for(cpus=4, free_bytes=64 * GIB) == 4


def test_a_full_machine_still_runs_one_worker() -> None:
    assert xdist_workers.workers_for(cpus=28, free_bytes=0) == 1


def test_the_tightest_limit_of_the_own_cgroup_and_its_parents_counts(tmp_path: Path) -> None:
    root, membership = cgroup(
        tmp_path,
        {
            "user.slice": {"memory.high": "max", "memory.max": str(20 * GIB), "memory.current": str(16 * GIB)},
            "user.slice/run.scope": {"memory.high": str(10 * GIB), "memory.max": "max", "memory.current": str(GIB)},
        },
    )
    assert xdist_workers.cgroup_headroom(root, membership) == 4 * GIB


def test_without_a_cgroup_limit_there_is_no_headroom_to_respect(tmp_path: Path) -> None:
    root, membership = cgroup(tmp_path, {"user.slice": {"memory.high": "max", "memory.max": "max"}})
    assert xdist_workers.cgroup_headroom(root, membership) is None
    assert xdist_workers.cgroup_headroom(root, tmp_path / "absent") is None


def test_ci_keeps_the_count_xdist_chooses() -> None:
    assert xdist_workers.auto_workers("logical", {"CI": "true"}) is None


def test_a_requested_count_is_still_held_to_the_memory(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(xdist_workers, "free_memory", lambda: 5 * GIB)
    assert xdist_workers.auto_workers("logical", {"PYTEST_XDIST_AUTO_NUM_WORKERS": "14"}) == 4
    assert xdist_workers.auto_workers("logical", {"PYTEST_XDIST_AUTO_NUM_WORKERS": "2"}) == 2


def test_n_logical_asks_the_root_conftest_first(
    request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("CI", raising=False)
    monkeypatch.setenv("PYTEST_XDIST_AUTO_NUM_WORKERS", "14")
    monkeypatch.setattr(xdist_workers, "free_memory", lambda: 5 * GIB)
    assert request.config.hook.pytest_xdist_auto_num_workers(config=request.config) == 4

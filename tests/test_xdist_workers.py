from __future__ import annotations

import pytest
import xdist_workers

GIB = 2**30


def test_a_machine_with_more_threads_than_memory_runs_as_many_workers_as_fit() -> None:
    assert xdist_workers.workers_for(cpus=28, free_bytes=9 * GIB) == 6


def test_a_big_machine_stops_at_the_count_past_which_the_suite_gets_no_faster() -> None:
    assert xdist_workers.workers_for(cpus=28, free_bytes=64 * GIB) == xdist_workers.FASTEST_WORKERS


def test_beside_the_ui_suite_each_gets_half_the_cores_and_half_the_memory() -> None:
    assert xdist_workers.workers_beside_the_ui(cpus=28, free_bytes=6 * GIB) == 3
    assert xdist_workers.workers_beside_the_ui(cpus=4, free_bytes=64 * GIB) == 2
    assert xdist_workers.workers_beside_the_ui(cpus=1, free_bytes=64 * GIB) == 1


def test_beside_the_ui_suite_more_than_four_workers_only_cost_memory() -> None:
    assert xdist_workers.workers_beside_the_ui(cpus=28, free_bytes=64 * GIB) == 4


def test_memory_never_raises_the_count_past_the_cpus() -> None:
    assert xdist_workers.workers_for(cpus=4, free_bytes=64 * GIB) == 4


def test_a_full_machine_still_runs_one_worker() -> None:
    assert xdist_workers.workers_for(cpus=28, free_bytes=0) == 1


def test_ci_keeps_the_count_xdist_chooses() -> None:
    assert xdist_workers.auto_workers("logical", {"CI": "true"}) is None


def test_an_explicit_zero_still_turns_the_workers_off() -> None:
    assert xdist_workers.auto_workers("logical", {"PYTEST_XDIST_AUTO_NUM_WORKERS": "0"}) == 0


def test_a_requested_count_is_still_held_to_the_memory(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(xdist_workers, "free_memory", lambda: 5 * GIB)
    assert xdist_workers.auto_workers("logical", {"PYTEST_XDIST_AUTO_NUM_WORKERS": "14"}) == 3
    assert xdist_workers.auto_workers("logical", {"PYTEST_XDIST_AUTO_NUM_WORKERS": "2"}) == 2


def test_n_logical_asks_the_root_conftest_first(
    request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("CI", raising=False)
    monkeypatch.setenv("PYTEST_XDIST_AUTO_NUM_WORKERS", "14")
    monkeypatch.setattr(xdist_workers, "free_memory", lambda: 5 * GIB)
    assert request.config.hook.pytest_xdist_auto_num_workers(config=request.config) == 3

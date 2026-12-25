from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from agent_testing import shared_results
from agent_testing.shared_results import worked_out_once


@pytest.fixture
def shelf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(shared_results, "_shelf_of_this_run", tmp_path)
    return tmp_path


class Work:
    def __init__(self, result: object) -> None:
        self.runs, self.result = 0, result

    def __call__(self) -> object:
        self.runs += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


@pytest.mark.usefixtures("shelf")
def test_what_one_worker_worked_out_no_other_works_out_again():
    first, second = Work(({"look": ("sees", {"page": 1})}, {"a.py": {1, 2}})), Work(None)

    assert worked_out_once("tools", first) == worked_out_once("tools", second) == first.result
    assert (first.runs, second.runs) == (1, 0)
    assert worked_out_once("prompts", second) is None


@pytest.mark.usefixtures("shelf")
def test_workers_that_ask_together_wait_for_the_one_that_works():
    work = Work("tools")

    with ThreadPoolExecutor(8) as workers:
        assert set(workers.map(lambda _: worked_out_once("tools", work), range(8))) == {"tools"}
    assert work.runs == 1


@pytest.mark.usefixtures("shelf")
def test_a_failure_is_not_handed_on():
    with pytest.raises(ValueError):
        worked_out_once("tools", Work(ValueError()))

    assert worked_out_once("tools", Work("built")) == "built"


def test_a_result_cut_off_while_it_is_written_is_worked_out_again(shelf: Path, monkeypatch: pytest.MonkeyPatch):
    def disk_full(path: Path, content: bytes) -> int:
        with path.open("wb") as file:
            file.write(content[:3])
        raise OSError("no space left")

    with monkeypatch.context() as full, pytest.raises(OSError):
        full.setattr(Path, "write_bytes", disk_full)
        worked_out_once("tools", Work("built"))

    assert worked_out_once("tools", Work("built")) == "built"


def test_another_run_starts_with_an_empty_shelf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    for run in ("one", "two"):
        (tmp_path / run).mkdir()
        monkeypatch.setattr(shared_results, "_shelf_of_this_run", tmp_path / run)
        assert worked_out_once("tools", Work(run)) == run


def test_a_run_without_workers_shares_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(shared_results, "_shelf_of_this_run", None)
    work = Work("tools")

    assert [worked_out_once("tools", work) for _ in range(2)] == ["tools", "tools"]
    assert work.runs == 2

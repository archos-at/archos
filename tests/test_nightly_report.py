from __future__ import annotations

import importlib
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ci"))

ci_depth = importlib.import_module("ci_depth")
report = importlib.import_module("nightly_report")


def green() -> dict:
    ran = (*ci_depth.required_for_production(), "site")
    return {job: {"result": "success"} for job in ran} | {"browser-renderer": {"result": "skipped"}}


def said(needs: dict, get=None) -> str:
    return report.said(get or history, needs=needs, repo="o/r", sha="b" * 40, web="https://x.test", run="9")


def history(path: str) -> dict:
    if "/runs?" in path:
        assert "event=schedule&branch=develop&status=success" in path
        return {"workflow_runs": [{"head_sha": "a" * 40}]}
    assert f"/compare/{'a' * 40}...{'b' * 40}" in path
    return {"total_commits": 3, "commits": [{"sha": "c" * 40, "commit": {"message": "fix: @someone (#1)\n\nbody"}}]}


def test_a_green_night_says_nothing():
    assert said(green()) == ""


@pytest.mark.parametrize("result", ["failure", "cancelled"])
def test_a_red_night_names_the_jobs_and_what_came_since_the_last_green_one(result):
    text = said(green() | {"site": {"result": result}})

    assert f"site ({result})" in text and "https://x.test/o/r/actions/runs/9" in text
    assert "- ccccccccc fix: someone (#1)" in text and "and 2 more" in text
    assert f"compare/{'a' * 40}...{'b' * 40}" in text
    assert "@" not in text, "an issue must not ping whoever a commit subject names"


def test_a_job_production_needs_that_did_not_run_is_not_green():
    assert "chat-path (skipped)" in said(green() | {"chat-path": {"result": "skipped"}})


def test_a_red_night_is_reported_when_its_history_cannot_be_read():
    def broken(path: str) -> dict:
        raise OSError("no")

    assert "could not be read" in said(green() | {"site": {"result": "failure"}}, broken)

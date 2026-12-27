from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "ci" / "commit_release_note_translations.sh"
CACHE = "releasenotes/translations/de.json"
STAND_IN_FOR_THE_CLI = '#!/usr/bin/env bash\ncp "${@: -1}" ' + CACHE + "\n"


def git(cwd: Path, *args: str) -> str:
    identity = ("-c", "user.name=t", "-c", "user.email=t@example.com")
    return subprocess.run(["git", *identity, *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def commit(repo: Path, path: str, text: str) -> None:
    (repo / path).parent.mkdir(parents=True, exist_ok=True)
    (repo / path).write_text(text)
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", path)


@pytest.fixture
def develop(tmp_path: Path) -> Path:
    repo = tmp_path / "work"
    repo.mkdir()
    git(repo, "init", "-q", "-b", "develop")
    commit(repo, CACHE, "{}\n")
    for number in range(20):
        commit(repo, f"history/{number}", "x")
    git(repo, "branch", "feature", "HEAD~5")
    git(tmp_path, "clone", "-q", "--bare", str(repo), "origin.git")
    git(repo, "remote", "add", "origin", str(tmp_path / "origin.git"))
    return repo


def test_a_develop_that_moved_on_is_fetched_without_its_history(develop: Path, tmp_path: Path):
    checkout = tmp_path / "checkout"
    git(tmp_path, "clone", "-q", "--depth=1", f"file://{tmp_path}/origin.git", str(checkout))
    git(develop, "checkout", "-q", "feature")
    commit(develop, "feature", "x")
    git(develop, "checkout", "-q", "develop")
    git(develop, "merge", "-q", "--no-ff", "-m", "merge", "feature")
    git(develop, "push", "-q", "origin", "develop")

    (checkout / CACHE).write_text('{"a": "b"}\n')
    (tmp_path / "bin").mkdir()
    (tmp_path / "bin" / "uv").write_text(STAND_IN_FOR_THE_CLI)
    (tmp_path / "bin" / "uv").chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{tmp_path}/bin:{os.environ['PATH']}",
        "RUNNER_TEMP": str(tmp_path),
        "BUILT_SHA": "0123456789ab",
    }
    subprocess.run(["bash", str(SCRIPT)], cwd=checkout, check=True, env=env, timeout=30)

    origin = tmp_path / "origin.git"
    assert git(origin, "show", f"develop:{CACHE}") == '{"a": "b"}'
    assert (
        git(origin, "log", "-1", "--format=%s", "develop")
        == "docs(release-notes): keep the German of 012345678 [skip ci]"
    )
    assert git(origin, "show", "develop:feature") == "x"
    assert int(git(checkout, "rev-list", "--all", "--count")) <= 3
    assert int(git(checkout, "config", "http.lowSpeedTime")) <= 30

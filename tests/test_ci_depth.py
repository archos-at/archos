"""How much of CI a run owes (ci/ci_depth.py)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

CI_DIR = Path(__file__).resolve().parents[1] / "ci"


def _load(name: str):
    sys.path.insert(0, str(CI_DIR))
    try:
        spec = importlib.util.spec_from_file_location(name, CI_DIR / f"{name}.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(str(CI_DIR))


depth = _load("ci_depth")


def _decide(event="pull_request", light="", base="develop", author="someone", labels=frozenset(), ref=""):
    def read() -> set[str]:
        if isinstance(labels, Exception):
            raise labels
        return set(labels)

    return depth.decide(event, ref, light, base, author, read)


@pytest.mark.parametrize(
    ("kwargs", "expected"),
    [
        ({}, "light"),
        ({"light": "true"}, "light"),
        ({"base": "claude/stack"}, "light"),
        ({"labels": {"backend", "no-release-note"}}, "light"),
        ({"labels": {depth.FULL_LABEL}}, "full"),
        ({"event": "push", "ref": "refs/heads/develop"}, "light"),
        ({"event": "push", "ref": "refs/heads/develop", "light": "false"}, "full"),
        ({"event": "push", "ref": "refs/heads/release/promote-1"}, "full"),
        ({"event": "schedule", "ref": "refs/heads/develop"}, "full"),
        ({"event": "workflow_dispatch", "ref": "refs/heads/develop"}, "full"),
        ({"event": "workflow_dispatch", "ref": "refs/heads/feat/x"}, "full"),
        ({"event": "merge_group", "light": "true"}, "full"),
        ({"light": "false"}, "full"),
        ({"base": "release/1"}, "full"),
        ({"author": "dependabot[bot]"}, "full"),
        ({"labels": RuntimeError("no")}, "full"),
    ],
)
def test_depth(kwargs, expected):
    assert _decide(**kwargs)[0] == expected


def test_a_push_reads_no_labels():
    def boom() -> set[str]:
        raise AssertionError("no lookup needed")

    assert depth.decide("push", depth.DEVELOP, "", "", "", boom)[0] == "light"


def test_a_push_to_develop_keeps_no_slow_job_and_reads_no_diff(tmp_path, monkeypatch):
    output = tmp_path / "output"
    for key, value in {"GITHUB_OUTPUT": str(output), "EVENT": "push", "GITHUB_REF": depth.DEVELOP}.items():
        monkeypatch.setenv(key, value)
    monkeypatch.delenv("BASE_SHA", raising=False)
    monkeypatch.delenv("LIGHT_RUNS", raising=False)
    monkeypatch.setattr(depth, "changed_by", lambda base: pytest.fail("a push keeps nothing"))

    assert depth.main() == 0
    assert "depth=light\n" in output.read_text() and "keep=[]\n" in output.read_text()


def test_depth_reads_the_labels_now_and_writes_its_outputs(tmp_path, monkeypatch):
    output = tmp_path / "output"
    for key, value in {
        "GITHUB_OUTPUT": str(output),
        "EVENT": "pull_request",
        "BASE_REF": "develop",
        "GITHUB_REPOSITORY": "o/r",
        "PR_NUMBER": "7",
        "GITHUB_TOKEN": "t",
        "BASE_SHA": "b" * 40,
    }.items():
        monkeypatch.setenv(key, value)
    paths: list[str] = []

    def get(path: str) -> dict:
        paths.append(path)
        return {"labels": [{"name": "ci"}, {"name": depth.FULL_LABEL}]}

    monkeypatch.setattr(depth, "github_get", lambda _url, _token: get)

    assert depth.main() == 0
    assert paths == ["/repos/o/r/pulls/7"]
    assert output.read_text() == f"depth=full\nreason=labelled {depth.FULL_LABEL}\nkeep=[]\n"


@pytest.mark.parametrize(
    ("changed", "jobs"),
    [
        (["apps/workspace/ui/features/chat/Thread.tsx", "packages/ifc-spatial-py/src/ifc_spatial/a.py"], []),
        (["apps/workspace/e2e/menu-focus.e2e.spec.ts"], ["workspace-e2e"]),
        (["apps/browser-renderer/test/guard.test.mjs"], ["runners", "browser-renderer"]),
        (["packages/agent/tests/tools/execute/test_execute_with_the_runner.py"], ["runner-e2e"]),
    ],
)
def test_a_change_to_a_slow_jobs_own_tests_keeps_it(changed, jobs):
    assert depth.kept_for_own_tests(changed) == jobs


def test_a_light_run_reads_what_the_pull_request_changes(tmp_path, monkeypatch):
    output = tmp_path / "output"
    for key, value in {"GITHUB_OUTPUT": str(output), "EVENT": "pull_request", "BASE_REF": "develop"}.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setenv("BASE_SHA", "base")
    monkeypatch.setenv("PR_NUMBER", "7")
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.setattr(depth, "github_get", lambda _url, _token: lambda _path: {"labels": []})
    monkeypatch.setattr(depth, "changed_by", lambda base: ["scripts/local-stack/check.cjs"] if base == "base" else [])

    assert depth.main() == 0
    assert "depth=light\n" in output.read_text() and 'keep=["chat-path"]\n' in output.read_text()


def test_an_unreadable_diff_is_a_full_run(tmp_path, monkeypatch):
    output = tmp_path / "output"
    for key, value in {"GITHUB_OUTPUT": str(output), "EVENT": "pull_request", "BASE_REF": "develop"}.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setenv("PR_NUMBER", "7")
    monkeypatch.setenv("GITHUB_TOKEN", "t")
    monkeypatch.delenv("BASE_SHA", raising=False)
    monkeypatch.setattr(depth, "github_get", lambda _url, _token: lambda _path: {"labels": []})

    assert depth.main() == 0
    assert output.read_text().startswith("depth=full\nreason=could not read the changed files")


def test_the_label_exists_in_the_repository_labels():
    labels = (CI_DIR.parent / ".github/labels.yml").read_text(encoding="utf-8")

    assert f"- name: {depth.FULL_LABEL}\n" in labels

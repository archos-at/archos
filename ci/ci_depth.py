#!/usr/bin/env python3
"""How much of CI a run owes, 'light' or 'full'."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections.abc import Callable
from collections.abc import Iterable
from fnmatch import fnmatchcase

from github_api import github_get

FULL_LABEL = "ci:full"
DEVELOP = "refs/heads/develop"
WHOLE_BACKEND = ("backend", "backend-coverage", "backend-suites")
OFF_A_PROMOTION = ("browser-renderer", "infra-preview")

# job -> (the tiers that start it, its own tests). A light run leaves these out, unless a pull request changes them.
LEFT_TO_PROMOTION: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "chat-path": (("backend", "workspace", "files"), ("scripts/local-stack/*",)),
    "workspace-e2e": (("workspace",), ("apps/workspace/e2e/*",)),
    "packages": (("packages",), ("packages/ifc-spatial-py/tests/*",)),
    "runners": (
        ("packages",),
        (
            "apps/code-runner/test/*",
            "apps/browser-renderer/test/*",
            "packages/document-design/test/*",
            "ci/code_runner_shard.sh",
        ),
    ),
    "browser-renderer": (("browser_renderer",), ("apps/browser-renderer/test/*",)),
    "runner-e2e": (("runner_e2e",), ("packages/agent/tests/tools/execute/*_with_the_runner.py",)),
    "agent-engine": (
        ("backend", "packages"),
        (
            "packages/agent/tests/core/test_grounding.py",
            "packages/agent/tests/knowledge/test_ifc_spatial_client_concurrency.py",
            "packages/agent/tests/tools/bim/test_ifc_measure_tool.py",
            "packages/agent/tests/tools/bim/test_question_battery.py",
        ),
    ),
    "files-memory": (("files_memory",), ("apps/files/memory/tests/*",)),
    "infra-preview": (
        ("infra",),
        (
            "deploy/pulumi/policy/*",
            "deploy/pulumi/scripts/preview-pull-request.sh",
            "deploy/pulumi/scripts/validate-crs*",
            "deploy/pulumi/scripts/summarize-plan*",
        ),
    ),
}


def kept_for_own_tests(changed: Iterable[str]) -> list[str]:
    changed = list(changed)
    return [
        job
        for job, (_, tests) in LEFT_TO_PROMOTION.items()
        if any(fnmatchcase(path, pattern) for path in changed for pattern in tests)
    ]


def owed_slow(*, whole: bool, depth: str, touched: set[str], keep: Iterable[str]) -> list[str]:
    """The LEFT_TO_PROMOTION jobs this run owes. What passed before does not count: a light run never ran them."""
    return [
        job
        for job, (tiers, _) in LEFT_TO_PROMOTION.items()
        if whole or (touched & set(tiers) and (depth != "light" or job in keep))
    ]


def required_for_production() -> tuple[str, ...]:
    return (*WHOLE_BACKEND, *(job for job in LEFT_TO_PROMOTION if job not in OFF_A_PROMOTION), "ci-ok")


def changed_by(base: str) -> list[str]:
    command = ["git", "diff", "--name-only", "--no-renames", f"{base}...HEAD"]
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout.splitlines()


def decide(
    event: str, ref: str, light_runs: str, base: str, author: str, labels: Callable[[], set[str]]
) -> tuple[str, str]:
    if event == "merge_group":
        return "full", "a merge queue run is always full: it is the last check before develop"
    develop_push = event == "push" and ref == DEVELOP
    if event != "pull_request" and not develop_push:
        return "full", f"a {event} run of {ref} is always full: a promotion or the nightly"
    if light_runs == "false":
        return "full", "light runs are off (CI_LIGHT_RUNS is 'false')"
    if develop_push:
        return "light", "a push to develop: the slow jobs run on a promotion and each night"
    if base.startswith("release/"):
        return "full", "a pull request into a release branch is always full"
    if author == "dependabot[bot]":
        return "full", "Dependabot merges itself once CI OK passes, so it gets the full suite"
    try:
        found = labels()
    except Exception as error:  # noqa: BLE001 - a lookup failure means a full run, never a red Plan
        return "full", f"could not read the labels ({error})"
    if FULL_LABEL in found:
        return "full", f"labelled {FULL_LABEL}"
    return "light", f"a pull request into {base}: the slow jobs run on a promotion and each night"


def main() -> int:
    repo = os.environ.get("GITHUB_REPOSITORY", "")

    def labels() -> set[str]:
        get = github_get(os.environ.get("GITHUB_API_URL", "https://api.github.com"), os.environ["GITHUB_TOKEN"])
        pull = get(f"/repos/{repo}/pulls/{int(os.environ['PR_NUMBER'])}")
        return {label.get("name", "") for label in pull.get("labels", [])}

    event = os.environ.get("EVENT", "")
    depth, reason = decide(
        event,
        os.environ.get("GITHUB_REF", ""),
        os.environ.get("LIGHT_RUNS", ""),
        os.environ.get("BASE_REF", ""),
        os.environ.get("AUTHOR", ""),
        labels,
    )
    keep: list[str] = []
    if depth == "light" and event == "pull_request":
        try:
            keep = kept_for_own_tests(changed_by(os.environ["BASE_SHA"]))
        except Exception as error:  # noqa: BLE001 - an unread diff means a full run, never a red Plan
            depth, reason = "full", f"could not read the changed files ({type(error).__name__}: {error})"
    print(f"depth: {depth} ({reason})")
    if keep:
        print(f"kept for their own tests: {', '.join(keep)}")
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(f"depth={depth}\nreason={reason}\nkeep={json.dumps(keep)}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())

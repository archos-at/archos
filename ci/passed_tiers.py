#!/usr/bin/env python3
"""Which tiers a run still owes: a tier that passed on the same files and jobs is not run again."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.parse
from collections.abc import Callable
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from github_api import github_get

ROOT = Path(__file__).resolve().parents[1]
FILTERS = ".github/filters.yml"
WORKFLOW = ".github/workflows/ci.yml"
PREFIX = "ci-passed-"
KEY_LENGTH = 12
TREE = "tree"
STEP_FLAGS_AND_DIFF_SCANS = ("migrations", "skills", "sast")
PARTLY_RUN_BY_A_PULL_REQUEST = ("backend", "workspace")
RUNS_PER_BRANCH = 8

Get = Callable[[str], Any]


def parse_filters(text: str) -> dict[str, list[str]]:
    tiers: dict[str, list[str]] = {}
    for line in text.splitlines():
        if head := re.fullmatch(r"(\w+):", line):
            tiers[head[1]] = []
        elif item := re.fullmatch(r"  - '([^']+)'", line):
            tiers[next(reversed(tiers))].append(item[1])
        elif line.strip() and not line.lstrip().startswith("#"):
            raise ValueError(f"{FILTERS}: cannot read {line!r}")
    return tiers


def matcher(patterns: Iterable[str]) -> Callable[[str], bool]:
    def expression(pattern: str) -> str:
        parts = re.split(r"(\*\*/|\*\*|\*)", pattern)
        return "".join({"**/": "(?:.*/)?", "**": ".*", "*": "[^/]*"}.get(part, re.escape(part)) for part in parts)

    compiled = re.compile("|".join(f"(?:{expression(pattern)})" for pattern in patterns) or r"(?!)")
    return lambda path: compiled.fullmatch(path) is not None


def jobs_of(workflow: str) -> dict[str, str]:
    body = workflow.partition("\njobs:\n")[2]
    parts = re.split(r"^  ([\w-]+):\n", body, flags=re.MULTILINE)
    return dict(zip(parts[1::2], parts[2::2], strict=True))


def tier_jobs(workflow: str, tiers: Iterable[str]) -> dict[str, dict[str, str]]:
    jobs = {name: text for name, text in jobs_of(workflow).items() if name not in ("changes", "ci-ok")}
    reads = {name: set(re.findall(r"needs\.changes\.outputs\.(\w+)", text)) for name, text in jobs.items()}
    also = {"workspace": "rls"}
    return {tier: {n: jobs[n] for n, read in reads.items() if read & {tier, also.get(tier)}} for tier in tiers}


def tier_key(tier: str, files: dict[str, str], patterns: list[str], jobs: dict[str, str]) -> str:
    matches = matcher(patterns)
    content = [tier, sorted((path, blob) for path, blob in files.items() if matches(path)), sorted(jobs.items())]
    return hashlib.sha256(json.dumps(content).encode()).hexdigest()[:KEY_LENGTH]


def passed_keys(get: Get, *, repo: str, branches: list[tuple[str, str]]) -> set[str]:
    found: set[str] = set()
    for branch, event in branches:
        query = urllib.parse.urlencode({"branch": branch, "event": event, "per_page": RUNS_PER_BRANCH})
        for run in get(f"/repos/{repo}/actions/workflows/ci.yml/runs?{query}").get("workflow_runs", []):
            if run.get("status") != "completed" or (run.get("head_repository") or {}).get("full_name") != repo:
                continue
            artifacts = get(f"/repos/{repo}/actions/runs/{run['id']}/artifacts?per_page=100").get("artifacts", [])
            for artifact in artifacts:
                name = artifact.get("name", "")
                if name.startswith(PREFIX) and artifact.get("expired") is False:
                    found |= set(name.removeprefix(PREFIX).split("-"))
    return found


def merged_branches(get: Get, *, repo: str, sha: str) -> list[str]:
    return [
        pull["head"]["ref"]
        for pull in get(f"/repos/{repo}/commits/{sha}/pulls")
        if pull.get("merge_commit_sha") == sha and ((pull.get("head") or {}).get("repo") or {}).get("full_name") == repo
    ]


def decide(
    *, event: str, whole: bool, touched: set[str], keys: dict[str, str], passed: set[str], parent_green: bool
) -> tuple[dict[str, bool], dict[str, str]]:
    if whole:
        return dict.fromkeys(keys, True), {}

    def counts(tier: str) -> bool:
        return keys.get(tier) in passed and (
            event != "push" or parent_green or tier not in (*PARTLY_RUN_BY_A_PULL_REQUEST, TREE)
        )

    owed = {tier: tier in touched and not counts(tier) for tier in keys}
    owed[TREE] = event != "push" or not counts(TREE)
    if event != "pull_request":
        return owed, {}
    return owed, {tier: key for tier, key in keys.items() if key and (tier == TREE or tier in touched)}


def runs_whole(event: str, ref: str) -> bool:
    return event not in ("pull_request", "push") or (event == "push" and ref.startswith("refs/heads/release/"))


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def _files(commit: str) -> dict[str, str]:
    entries = (line.split("\t", 1) for line in _git("ls-tree", "-r", "--full-tree", commit).splitlines())
    return {path: meta.split()[2] for meta, path in entries}


def _tested_commit(event: str, sha: str, head: str) -> str | None:
    if event != "pull_request":
        return sha
    if subprocess.run(["git", "cat-file", "-e", f"{sha}^{{commit}}"], cwd=ROOT, check=False).returncode != 0:
        _git("fetch", "-q", "--filter=blob:none", "origin", sha)
    return sha if head in _git("rev-list", "--parents", "-n", "1", sha).split()[1:] else None


def _workflow_at_base(base: str) -> str:
    return _git("show", f"{_git('merge-base', base, 'HEAD').strip()}:{WORKFLOW}")


def _passed(event: str, repo: str, sha: str) -> set[str]:
    try:
        get = github_get(os.environ.get("GITHUB_API_URL", "https://api.github.com"), os.environ["GITHUB_TOKEN"])
        if event == "pull_request":
            branches = [(os.environ["GITHUB_HEAD_REF"], "pull_request")]
        else:
            branches = [(branch, "pull_request") for branch in merged_branches(get, repo=repo, sha=sha)]
        return passed_keys(get, repo=repo, branches=branches)
    except Exception as error:  # noqa: BLE001 - an unread record only means a tier runs again
        print(f"::notice title=Passed tiers::lookup failed ({type(error).__name__}: {error}); nothing is skipped")
        return set()


def main() -> int:
    env = os.environ
    event, sha, base = env["EVENT"], env["GITHUB_SHA"], env.get("BASE", "")
    filters = parse_filters((ROOT / FILTERS).read_text(encoding="utf-8"))
    workflow = (ROOT / WORKFLOW).read_text(encoding="utf-8")
    jobs = tier_jobs(workflow, filters)
    touched = {tier for tier, hit in (json.loads(env.get("TIERS") or "{}") or {}).items() if hit == "true"}
    before = tier_jobs(_workflow_at_base(base), filters) if base else jobs
    rewired = {tier for tier in filters if jobs[tier] != before[tier]}
    touched |= rewired
    tested = _tested_commit(event, sha, env.get("HEAD_SHA", ""))
    keys = {tier: "" for tier in filters}
    if tested:
        files = _files(tested)
        patterns = parse_filters(_git("show", f"{tested}:{FILTERS}"))
        jobs_tested = tier_jobs(_git("show", f"{tested}:{WORKFLOW}"), patterns)
        keys |= {
            t: tier_key(t, files, patterns[t], jobs_tested[t]) for t in patterns if t not in STEP_FLAGS_AND_DIFF_SCANS
        }
        keys[TREE] = tier_key(TREE, files, ["**"], {})
    else:
        keys[TREE] = ""
    whole = runs_whole(event, env.get("GITHUB_REF", ""))
    labelled_full = event == "pull_request" and env.get("DEPTH") == "full"
    owed, record = decide(
        event=event,
        whole=whole,
        touched=touched,
        keys=keys,
        passed=set() if whole or labelled_full else _passed(event, env["GITHUB_REPOSITORY"], sha),
        parent_green=env.get("PARENT_GREEN") == "true",
    )
    gates = {tier: sorted(names) for tier, names in jobs.items()}
    gates[TREE] = sorted(set(jobs_of(workflow)) - {"changes", "ci-ok"})
    outputs = {tier: "true" if run else "false" for tier, run in owed.items() if tier != TREE}
    outputs |= {
        "reused": "false" if owed[TREE] else "true",
        "rls": outputs["workspace"] if event == "pull_request" else str(whole or "workspace" in touched).lower(),
        "engine": str(whole or bool(touched & {"backend", "packages"})).lower(),
        "rewired": json.dumps(sorted(rewired)),
        "record": json.dumps({key: gates[tier] for tier, key in record.items()}),
    }
    for tier in owed:
        state = "runs" if owed[tier] else "passed before on these files" if tier in touched else "not touched"
        print(f"{tier}: {state} {keys[tier]}")
    with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as handle:
        handle.writelines(f"{name}={value}\n" for name, value in outputs.items())
    return 0


if __name__ == "__main__":
    sys.exit(main())

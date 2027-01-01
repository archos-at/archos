#!/usr/bin/env python3
"""Whether the slow jobs passed on what is about to reach production: the pinned images and the deployed code."""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Callable

import ci_depth
import passed_tiers
from github_api import Get
from github_api import github_get

STACK = "deploy/pulumi/Pulumi.prod.yaml"
PIN = re.compile(r"^ +[\w-]+:imageTag: *[\"']?sha-([0-9a-f]{40})", re.MULTILINE)
PROMOTION_BRANCH = "release/promote-{}"
COMMITS_LOOKED_BACK = 20

SameCode = Callable[[str, str], bool]


def job_names(workflow: str) -> dict[str, str]:
    jobs = passed_tiers.jobs_of(workflow)
    names = {}
    for job in ci_depth.required_for_production():
        name = re.search(r"^    name: (.+)$", jobs[job], re.MULTILINE)
        if name is None:
            raise ValueError(f"{job} has no name in ci.yml")
        names[job] = "CI OK" if job == "ci-ok" else name[1]
    return names


def not_passed(names: dict[str, str], jobs: list[dict]) -> list[str]:
    """Every required job that is missing, unfinished or anything but a success, matrix legs included."""
    problems = []
    for required in names.values():
        stem, matrix, _ = required.partition("${{")
        found = [job for job in jobs if (job["name"].startswith(stem) if matrix else job["name"] == required)]
        if not found:
            problems.append(f"{required}: missing")
        problems += [
            f"{job['name']}: {job.get('conclusion') or 'not finished'}"
            for job in found
            if job.get("conclusion") != "success"
        ]
    return problems


def promotion_of(get: Get, *, repo: str, pin: str, names: dict[str, str], same_code: SameCode) -> list[str]:
    branch = PROMOTION_BRANCH.format(pin[:9])
    runs = get(f"/repos/{repo}/actions/workflows/ci.yml/runs?branch={branch}&event=push&per_page=20")
    for run in runs.get("workflow_runs", []):
        if (run.get("head_repository") or {}).get("full_name") != repo or run.get("event") != "push":
            continue
        if not same_code(run["head_sha"], pin):
            return [f"the newest run of {branch} tested other code than {pin[:9]}"]
        jobs = get(f"/repos/{repo}/actions/runs/{run['id']}/jobs?filter=latest&per_page=100").get("jobs", [])
        return [f"{branch}, run {run['id']}: {problem}" for problem in not_passed(names, jobs)]
    return [f"{branch}: CI never ran, so {pin[:9]} was never tested whole"]


def refusals(
    *, commits: list[str], pin_of: Callable[[str], str], proof: Callable[[str], list[str]], same_code: SameCode
) -> list[str]:
    """The newest commit is deployed; older ones with the same code may hold the run that tested that code."""
    deployed = commits[0]
    images = proof(pin_of(deployed))
    if images:
        return images
    for commit in commits:
        if not same_code(commit, deployed):
            break
        pin = pin_of(commit)
        if same_code(pin, deployed) and not proof(pin):
            return []
    return ["the code being deployed is not the code of any promotion that passed"]


def _same_code(first: str, second: str) -> bool:
    if not (passed_tiers.available(first) and passed_tiers.available(second)):
        raise ValueError(f"cannot read {first[:9]} or {second[:9]}")
    return not passed_tiers._git("diff", "--name-only", "--no-renames", first, second, "--", ".", f":(exclude){STACK}")


def _pin_of(commit: str) -> str:
    pin = PIN.search(passed_tiers._git("show", f"{commit}:{STACK}"))
    if pin is None:
        raise ValueError(f"{STACK} pins no sha- tag at {commit[:9]}")
    return pin[1]


def main() -> int:
    env = os.environ
    try:
        get = github_get(env.get("GITHUB_API_URL", "https://api.github.com"), env["GITHUB_TOKEN"])
        repo = env["GITHUB_REPOSITORY"]
        names = job_names((passed_tiers.ROOT / passed_tiers.WORKFLOW).read_text(encoding="utf-8"))
        proven: dict[str, list[str]] = {}

        def proof(pin: str) -> list[str]:
            if pin not in proven:
                proven[pin] = promotion_of(get, repo=repo, pin=pin, names=names, same_code=_same_code)
            return proven[pin]

        commits = passed_tiers._git("rev-list", "--first-parent", f"--max-count={COMMITS_LOOKED_BACK}", "HEAD").split()
        problems = refusals(commits=commits, pin_of=_pin_of, proof=proof, same_code=_same_code)
    except Exception as error:  # noqa: BLE001 - a proof that cannot be read is no proof
        problems = [f"the proof could not be read ({type(error).__name__}: {error})"]
    for problem in problems:
        print(f"::{env.get('LEVEL', 'error')} title=Not proven for production::{problem}")
    if not problems:
        print("The slow jobs passed on the pinned images and on the code being deployed.")
        return 0
    print("To deploy it all the same: gh workflow run deploy.yml --ref develop -f target=prod")
    return 1


if __name__ == "__main__":
    sys.exit(main())

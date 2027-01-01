#!/usr/bin/env python3
"""What the nightly run has to say: nothing when green, else the failed jobs and what came since the last green one."""

from __future__ import annotations

import json
import os
import sys

import ci_depth
from github_api import Get
from github_api import github_get

MOST_COMMITS = 100


def broken_jobs(needs: dict[str, dict]) -> dict[str, str]:
    """A job production needs may not be skipped either: a nightly that ran less is not green."""
    required = ci_depth.required_for_production()
    return {
        job: need["result"]
        for job, need in needs.items()
        if need["result"] in ("failure", "cancelled") or (job in required and need["result"] != "success")
    }


def since_last_green(get: Get, *, repo: str, sha: str, web: str) -> str:
    query = "event=schedule&branch=develop&status=success&per_page=1"
    runs = get(f"/repos/{repo}/actions/workflows/ci.yml/runs?{query}").get("workflow_runs", [])
    if not runs:
        return "No earlier green nightly run was found."
    green = runs[0]["head_sha"]
    compared = get(f"/repos/{repo}/compare/{green}...{sha}?per_page={MOST_COMMITS}")
    lines = [
        f"- {commit['sha'][:9]} {commit['commit']['message'].splitlines()[0].replace('@', '')}"
        for commit in compared.get("commits", [])
    ]
    total = compared.get("total_commits", len(lines))
    if total > len(lines):
        lines.append(f"- and {total - len(lines)} more")
    heading = f"{total} commits since the last green nightly ({web}/{repo}/compare/{green}...{sha}):"
    return "\n".join([heading, "", *lines])


def said(get: Get, *, needs: dict[str, dict], repo: str, sha: str, web: str, run: str) -> str:
    broken = broken_jobs(needs)
    if not broken:
        return ""
    jobs = ", ".join(f"{job} ({result})" for job, result in broken.items())
    head = f"The nightly run of {sha[:9]} is red: {jobs}. Run: {web}/{repo}/actions/runs/{run}"
    try:
        history = since_last_green(get, repo=repo, sha=sha, web=web)
    except Exception as error:  # noqa: BLE001 - the red run is reported even when its history cannot be read
        history = f"The commits since the last green nightly could not be read ({type(error).__name__})."
    return f"{head}\n\n{history}\n"


def main() -> int:
    env = os.environ
    get = github_get(env.get("GITHUB_API_URL", "https://api.github.com"), env["GITHUB_TOKEN"])
    print(
        said(
            get,
            needs=json.loads(env["NEEDS"]),
            repo=env["GITHUB_REPOSITORY"],
            sha=env["GITHUB_SHA"],
            web=env.get("GITHUB_SERVER_URL", "https://github.com"),
            run=env["GITHUB_RUN_ID"],
        ),
        end="",
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

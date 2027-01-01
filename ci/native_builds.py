#!/usr/bin/env python3
"""What the Archicad add-on and file server workflows run per event: a private repository pays for GitHub's machines."""

from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
import urllib.parse
from collections.abc import Callable
from collections.abc import Iterable
from pathlib import Path

from github_api import Get
from github_api import github_get
from github_api import workflow_path

RELEVANT = {
    "archicad-addon": (
        ".github/workflows/archicad-addon.yml",
        "ci/native_builds.py",
        "ci/github_api.py",
        "apps/archicad-addon/**",
        "apps/cad-connector/**",
        "contracts/cad-*.json",
        "packages/brand/identity.json",
        "packages/document-design/default/fonts/**",
    ),
    "file-server": (
        ".github/workflows/file-server.yml",
        ".github/actions/setup-bun/**",
        "ci/native_builds.py",
        "ci/github_api.py",
        "apps/file-server/**",
        "contracts/file-server.json",
        "contracts/file-server-release.json",
        "taskfiles/file-server.yml",
        "packages/brand/tokens.json",
        "packages/knowledge-layer/tests/fixtures/torn_words.json",
    ),
}
PARTS = {
    "archicad-addon": ("addon", "connector", "windows_installer", "mac_addon", "mac_connector"),
    "file-server": ("windows", "mac"),
}
FULL_RUN_EVENTS = ("schedule", "workflow_dispatch")
RELEASE_REF = "refs/heads/develop"
SELF = (".github/workflows/*", "ci/*")
PROSE = ("*README.md",)

ADDON = (
    "apps/archicad-addon/CMakeLists.txt",
    "apps/archicad-addon/addon.json",
    "apps/archicad-addon/cmake/*",
    "apps/archicad-addon/core/*",
    "apps/archicad-addon/platform/*",
    "apps/archicad-addon/palette/*",
    "apps/archicad-addon/tests/*.cpp",
    "apps/archicad-addon/tests/*.hpp",
    "apps/archicad-addon/tests/CMakeLists.txt",
    "apps/archicad-addon/tools/compile_resources.py",
    "apps/archicad-addon/tools/fetch.py",
    "contracts/cad-addon-pipe.json",
    "contracts/cad-machine-policy.json",
    "packages/brand/identity.json",
)
NOT_ON_A_MAC = ("apps/archicad-addon/platform/windows/*", "apps/archicad-addon/tests/windows_*")
CONNECTOR = (
    "apps/cad-connector/*",
    "apps/archicad-addon/addon.json",
    "apps/archicad-addon/tools/check_connector.py",
    "apps/archicad-addon/tools/fetch.py",
    "contracts/cad-*.json",
)
WINDOWS_INSTALLER = (
    "apps/archicad-addon/installer/windows/*",
    "apps/archicad-addon/installer/*.ps1",
    "apps/archicad-addon/tests/windows_installer/*",
    "apps/archicad-addon/tests/windows_updater/*",
    "apps/archicad-addon/tests/release_for_test.py",
    "apps/archicad-addon/tools/build_installer.py",
    "apps/archicad-addon/tools/build_version.py",
    "apps/archicad-addon/tools/machine_contract.py",
    "apps/archicad-addon/tools/policy_templates.py",
    "apps/archicad-addon/tools/release.py",
    "apps/archicad-addon/tools/sign.ps1",
    "contracts/cad-install-outcome.json",
    "contracts/cad-machine-*.json",
    "packages/document-design/default/fonts/*",
)
MAC_PACKAGING = (
    "apps/cad-connector/packaging/*",
    "apps/cad-connector/pyproject.toml",
    "apps/cad-connector/uv.lock",
    "apps/cad-connector/tests/test_frozen_end_to_end.py",
    "apps/archicad-addon/tools/check_connector.py",
)
ASKS_WHICH_SYSTEM = re.compile(r"\bsys\.platform\b|\bplatform\.system\b|\bos\.name\b|\bimport (keyring|ctypes|fcntl)\b")
WINDOWS_ONLY = (
    "apps/file-server/build/installer/install.ps1",
    "apps/file-server/build/publisher.mjs",
    "apps/file-server/src/config/mapped-drives*",
    "apps/file-server/src/config/windows-system*",
    "apps/file-server/src/install/windows*",
)


def matches(path: str, patterns: Iterable[str]) -> bool:
    return any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns)


def relevant(workflow: str, changed: Iterable[str]) -> list[str]:
    return [path for path in changed if matches(path, RELEVANT[workflow]) and not matches(path, PROSE)]


def pull_request_parts(workflow: str, changed: Iterable[str], read: Callable[[str], str]) -> set[str]:
    paths = relevant(workflow, changed)
    if any(matches(path, SELF) for path in paths):
        return set(PARTS[workflow])
    if workflow == "file-server":
        parts = {"windows"} if paths else set()
        return parts | ({"mac"} if any(not matches(path, WINDOWS_ONLY) for path in paths) else set())
    parts = set()
    if any(matches(path, ADDON) for path in paths):
        parts.add("addon")
    if any(matches(path, ADDON) and not matches(path, NOT_ON_A_MAC) for path in paths):
        parts.add("mac_addon")
    if any(matches(path, CONNECTOR) for path in paths):
        parts.add("connector")
    if any(
        matches(path, MAC_PACKAGING)
        or (matches(path, ("apps/cad-connector/src/*.py",)) and ASKS_WHICH_SYSTEM.search(read(path)))
        for path in paths
    ):
        parts.add("mac_connector")
    if any(matches(path, WINDOWS_INSTALLER) for path in paths):
        parts |= {"windows_installer", "addon", "connector"}
    return parts


def last_success(get: Get, *, repo: str, path: str, branch: str) -> str | None:
    workflow = urllib.parse.quote(path.rsplit("/", 1)[-1])
    query = urllib.parse.urlencode({"branch": branch, "status": "success", "per_page": 100})
    runs = get(f"/repos/{repo}/actions/workflows/{workflow}/runs?{query}")["workflow_runs"]
    return next((run["head_sha"] for run in runs if run["event"] in FULL_RUN_EVENTS), None)


def _changed(since: str) -> list[str]:
    command = ["git", "diff", "--name-only", "--no-renames", since, "HEAD"]
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout.splitlines()


def _read(path: str) -> str:
    file = Path(path)
    return file.read_text(encoding="utf-8") if file.is_file() else ""


def is_private(event_path: str | None) -> bool:
    """A private repository is billed, so only an event that says the repository is public counts as public."""
    try:
        return json.loads(Path(event_path or "").read_text(encoding="utf-8"))["repository"]["private"] is not False
    except (OSError, ValueError, KeyError, TypeError):
        return True


def plan(workflow: str, event: str, *, private: bool) -> tuple[bool, set[str], str]:
    everything = set(PARTS[workflow])
    if private:
        if event == "workflow_dispatch" and os.environ.get("GITHUB_REF") == RELEASE_REF:
            return True, everything, "private repository, a release started by hand: everything"
        return False, set(), "private repository: Mac and Windows only for a release started by hand from develop"
    if event == "workflow_dispatch":
        return True, everything, "started by hand: everything"
    if event == "pull_request":
        parts = pull_request_parts(workflow, _changed("HEAD^1"), _read)
        return False, parts, "pull request: the short proof of what changed"
    repo = os.environ["GITHUB_REPOSITORY"]
    get = github_get(os.environ.get("GITHUB_API_URL", "https://api.github.com"), os.environ["GITHUB_TOKEN"])
    path = workflow_path(os.environ["GITHUB_WORKFLOW_REF"], repo)
    since = last_success(get, repo=repo, path=path, branch=os.environ["GITHUB_REF_NAME"])
    if since is None:
        return True, everything, "no full run has passed yet: everything"
    if relevant(workflow, _changed(since)):
        return True, everything, f"changed since the full run that passed at {since}: everything"
    return False, set(), f"nothing changed since the full run that passed at {since}: nothing"


def main() -> int:
    workflow = sys.argv[1]
    event = os.environ["GITHUB_EVENT_NAME"]
    private = is_private(os.environ.get("GITHUB_EVENT_PATH"))
    try:
        full, parts, reason = plan(workflow, event, private=private)
    except Exception as error:  # noqa: BLE001 - what cannot be decided is run, never skipped
        full, parts = event != "pull_request", set(PARTS[workflow])
        reason = f"could not decide ({type(error).__name__}: {error}), so everything runs"
        print(f"::warning title=What to run::{reason}")
    print(f"::notice title=What to run::{reason}")
    linux = full or event != "schedule"
    values = {"full": full, "linux": linux, "hosted_linux": full or (linux and not private)}
    values |= {part: part in parts for part in PARTS[workflow]}
    lines = [f"{name}={'true' if value else 'false'}" for name, value in values.items()]
    print("\n".join(lines))
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as handle:
            handle.write("\n".join(lines) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())

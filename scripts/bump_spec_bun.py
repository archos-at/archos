#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = ROOT / "apps" / "workspace"
PACKAGE = WORKSPACE / "package.json"
SETUP_BUN = ROOT / ".github" / "actions" / "setup-bun" / "action.yml"
REGISTRY = "https://registry.npmjs.org/"
FIX = "task workspace:bun:bump"

RUNNER = re.compile(r"bunx bun@(\d+\.\d+\.\d+-canary\.(\d{8})\.\d+) test")
BUN_CANARY = re.compile(r"\d+\.\d+\.\d+-canary\.(\d{8})\.(\d+)")
TYPES_CANARY = re.compile(r"\d+\.\d+\.\d+-canary\.(\d{8})T\d{6}")


def pinned() -> str:
    match = re.search(r'default:\s*"(\d+\.\d+\.\d+)"', SETUP_BUN.read_text(encoding="utf-8"))
    if not match:
        raise SystemExit(f"{SETUP_BUN} declares no exact default Bun version")
    return match.group(1)


def mismatch(test_specs: str, bun_types: str, pinned_bun: str) -> str | None:
    runner = RUNNER.search(test_specs)
    if runner:
        types = TYPES_CANARY.fullmatch(bun_types)
        if types and types.group(1) == runner.group(2):
            return None
        return (
            f"bun-types is {bun_types}, but `test:specs` runs Bun {runner.group(1)}: the types must be that day's "
            f"canary ({runner.group(2)}). Run `{FIX} -- {runner.group(2)}` to move both to one day, "
            f"or `{FIX}` for the newest; never bump either alone."
        )
    if bun_types == pinned_bun:
        return None
    return (
        f"bun-types is {bun_types}, but `test:specs` runs the pinned Bun {pinned_bun} (setup-bun): "
        f"run `{FIX}` to set bun-types to it."
    )


def pick(bun_versions: list[str], types_versions: list[str], day: str | None) -> tuple[str, str]:
    runners: dict[str, tuple[int, str]] = {}
    for version in bun_versions:
        match = BUN_CANARY.fullmatch(version)
        if match and int(match.group(2)) >= runners.get(match.group(1), (0, ""))[0]:
            runners[match.group(1)] = (int(match.group(2)), version)
    types = {match.group(1): version for version in types_versions if (match := TYPES_CANARY.fullmatch(version))}
    days = sorted(set(runners) & set(types))
    if day is not None:
        days = [candidate for candidate in days if candidate == day]
    if not days:
        raise SystemExit(f"npm has no `bun` and `bun-types` canary of one day{f' {day}' if day else ''}")
    return runners[days[-1]][1], types[days[-1]]


def rewrite(text: str, runner: str | None, bun_types: str) -> str:
    if runner is not None:
        text, count = re.subn(r"bunx bun@\d+\.\d+\.\d+-canary\.\d{8}\.\d+ test", f"bunx bun@{runner} test", text)
        if count != 1:
            raise SystemExit(f"{PACKAGE} has {count} canary runners in its scripts, not one")
    text, count = re.subn(r'("bun-types":\s*)"[^"]+"', rf'\g<1>"{bun_types}"', text)
    if count != 1:
        raise SystemExit(f"{PACKAGE} names bun-types {count} times, not once")
    return text


def versions(package: str) -> list[str]:
    request = urllib.request.Request(REGISTRY + package, headers={"Accept": "application/vnd.npm.install-v1+json"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return list(json.load(response)["versions"])


def main() -> int:
    parser = argparse.ArgumentParser(description="Move the Bun that runs the specs and bun-types in one change.")
    parser.add_argument("day", nargs="?", help="the canary day, YYYYMMDD (default: the newest both packages have)")
    day = parser.parse_args().day
    text = PACKAGE.read_text(encoding="utf-8")
    if RUNNER.search(json.loads(text)["scripts"]["test:specs"]):
        runner, bun_types = pick(versions("bun"), versions("bun-types"), day)
    else:
        runner, bun_types = None, pinned()
    PACKAGE.write_text(rewrite(text, runner, bun_types), encoding="utf-8")
    subprocess.run(["bun", "install"], cwd=WORKSPACE, check=True)
    print(f"test:specs runs Bun {runner or pinned()}; bun-types is {bun_types}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

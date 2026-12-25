#!/usr/bin/env python3


from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

import ratchet
from repo_files import repo_files

BASELINE = Path("ci/nesting_baseline.json")
SCOPE = ("packages/*/src/*.py", "packages/*/src/**/*.py", "apps/agent-host/src/**/*.py")
RUFF = (
    "check",
    "--preview",
    "--select",
    "PLR1702",
    "--config",
    "lint.ignore = []",
    "--config",
    "lint.pylint.max-nested-blocks = 2",
    "--output-format",
    "json",
    "--no-cache",
    "--exit-zero",
)


def tracked_sources(root: Path) -> list[str]:
    return repo_files(root, *SCOPE)


def ruff_binary() -> str:
    local = Path(sys.executable).with_name("ruff")
    return str(local) if local.exists() else "ruff"


def findings_per_file(root: Path, paths: list[str]) -> dict[str, int]:
    if not paths:
        return {}
    ran = subprocess.run([ruff_binary(), *RUFF, *paths], cwd=root, check=True, capture_output=True, text=True)
    counts = Counter(
        Path(item["filename"]).resolve().relative_to(root.resolve()).as_posix() for item in json.loads(ran.stdout)
    )
    return dict(counts)


def too_many(key: str, count: int, allowed: int) -> str:
    return f"{key}: {count} function(s) nest past two levels, {allowed} allowed. Name the inner block."


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Keep a third level of nesting out of Python functions that do not have one yet.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--update", action="store_true", help="Lower and remove baseline entries; never raise one.")
    mode.add_argument("--rebaseline", action="store_true", help="Record the tree as it is, growth included.")
    args = parser.parse_args(argv)

    root = Path.cwd()
    current = findings_per_file(root, tracked_sources(root))
    baseline_path = root / BASELINE
    baseline = ratchet.load(baseline_path)
    if args.rebaseline:
        ratchet.write(baseline_path, current)
        print(f"Nesting baseline rewritten: {len(current)} file(s), {sum(current.values())} finding(s).")
        return 0
    if args.update:
        baseline = ratchet.tightened(current, baseline)
        ratchet.write(baseline_path, baseline)

    findings, slack = ratchet.compare(current, baseline, too_many)
    if findings:
        print(f"Nesting check FAILED ({len(findings)} finding(s)):", file=sys.stderr)
        for finding in findings:
            print(f"  - {finding}", file=sys.stderr)
        print("Return early, or name the inner block as a function.", file=sys.stderr)
        return 1
    print(f"Nesting check passed: {len(baseline)} file(s) held at baseline, every other source at two levels.")
    ratchet.report_slack(slack)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

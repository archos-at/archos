#!/usr/bin/env python3
"""The test files of one shard: `python3 ci/test_shard.py 1/4 tests/ evals/ --ignore=tests/test_x.py`."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Collection
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DURATIONS = ROOT / "tests" / ".test_durations"
IMPORT_SECONDS = 0.1
USES_THE_WORKSPACE = re.compile(r"""["'](?:bun|bunx|node|npx|npm)["']|node_modules""")
WORKSPACE_INSTALL_SECONDS = 80.0
PATTERNS = ("test_*.py", "*_test.py")
NOT_COLLECTED = {"node_modules", "venv", "build", "dist"}


def test_files(roots: list[str], ignored: set[str], root: Path = ROOT) -> list[str]:
    found = {path.relative_to(root) for top in roots for pattern in PATTERNS for path in (root / top).rglob(pattern)}
    return sorted(
        path.as_posix()
        for path in found
        if path.as_posix() not in ignored
        and not any(part.startswith(".") or part in NOT_COLLECTED for part in path.parts)
    )


def recorded() -> dict[str, float]:
    return json.loads(DURATIONS.read_text(encoding="utf-8"))


def weights(files: list[str], durations: dict[str, float]) -> dict[str, float]:
    known: dict[str, float] = {}
    for test, seconds in durations.items():
        file = test.partition("::")[0]
        known[file] = known.get(file, 0.0) + seconds
    unrecorded = sum(known.values()) / len(known) if known else 0.0
    return {file: known.get(file, unrecorded) + IMPORT_SECONDS for file in files}


def workspace_users(files: list[str], root: Path = ROOT) -> set[str]:
    return {file for file in files if USES_THE_WORKSPACE.search((root / file).read_text(encoding="utf-8"))}


def shards(weight: dict[str, float], total: int, first: Collection[str] = ()) -> list[list[str]]:
    """Files by weight; `first` all go to shard 1, the only one CI installs the workspace's packages for."""
    split: list[list[str]] = [[] for _ in range(total)]
    load = [0.0] * total
    if first:
        split[0] = list(first)
        load[0] = WORKSPACE_INSTALL_SECONDS + sum(weight[file] for file in first)
    for file in sorted(weight.keys() - set(first), key=lambda name: (-weight[name], name)):
        lightest = load.index(min(load))
        split[lightest].append(file)
        load[lightest] += weight[file]
    return [sorted(files) for files in split]


def heaviest_first(files: list[str]) -> list[str]:
    weight = weights(files, recorded())
    return sorted(files, key=lambda file: -weight[file])


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Print the test files of one shard.")
    parser.add_argument("shard", help="which of how many, as 1/4")
    parser.add_argument("roots", nargs="+")
    parser.add_argument("--ignore", action="append", default=[])
    args = parser.parse_args(argv[1:])
    index, total = (int(part) for part in args.shard.split("/"))
    if not 1 <= index <= total:
        parser.error(f"no shard {args.shard}")
    files = test_files(args.roots, set(args.ignore))
    print("\n".join(shards(weights(files, recorded()), total, workspace_users(files))[index - 1]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

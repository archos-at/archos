from __future__ import annotations

import json
from collections.abc import Callable
from collections.abc import Sized
from pathlib import Path

SOURCE = "ci/checks/ratchet.py"

Counts = dict[str, int]


def load(path: Path) -> Counts:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def write(path: Path, counts: Counts) -> None:
    path.write_text(json.dumps(dict(sorted(counts.items())), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def compare(
    current: Counts, baseline: Counts, too_many: Callable[[str, int, int], str], floor: int = 0
) -> tuple[list[str], list[str]]:
    """What grew past its allowance, worded by `too_many(key, count, allowed)`, and the entries that can come down."""
    grown = [
        too_many(key, count, max(baseline.get(key, 0), floor))
        for key, count in sorted(current.items())
        if count > max(baseline.get(key, 0), floor)
    ]
    slack = [key for key, allowed in sorted(baseline.items()) if current.get(key, 0) < allowed > floor]
    return grown, slack


def tightened(current: Counts, baseline: Counts, floor: int = 0) -> Counts:
    lowered = {key: min(allowed, current.get(key, 0)) for key, allowed in baseline.items()}
    return {key: count for key, count in lowered.items() if count > floor}


def report_slack(slack: Sized) -> None:
    if slack:
        entries = "entry" if len(slack) == 1 else "entries"
        print(f"  {len(slack)} baseline {entries} can be lowered: `task baselines:tighten`.")

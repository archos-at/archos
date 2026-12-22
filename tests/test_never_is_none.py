from __future__ import annotations

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [*ROOT.glob("packages/*/src"), *ROOT.glob("apps/*/src")]
REMEDY = (
    "the monotonic clock starts at zero on boot, so on a fresh host 0.0 reads as 'a moment ago': "
    "store None for 'never happened' and test for it"
)


def _means_a_moment(target: ast.expr) -> bool:
    name = getattr(target, "attr", getattr(target, "id", ""))
    return name.endswith("_at") or "last_" in name


def zero_moments(source: str) -> list[int]:
    if "monotonic()" not in source:
        return []
    found = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Assign | ast.AnnAssign) and isinstance(node.value, ast.Constant):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            if isinstance(node.value.value, float) and node.value.value == 0 and any(map(_means_a_moment, targets)):
                found.append(node.lineno)
    return found


def test_no_clock_reading_starts_at_zero():
    found = [
        f"{path.relative_to(ROOT)}:{line}"
        for root in SOURCES
        for path in root.rglob("*.py")
        for line in zero_moments(path.read_text("utf-8"))
    ]
    assert found == [], REMEDY


@pytest.mark.parametrize("line", ["_failed_at = 0.0", "self._last_flush = 0.0", "_read_at: float = 0.0"])
def test_a_zero_moment_is_found(line):
    assert zero_moments(f"import time\nnow = time.monotonic()\n{line}\n") == [3]


@pytest.mark.parametrize("line", ["_failed_at = None", "_open_until = 0.0", "total = 0"])
def test_a_deadline_or_a_count_is_not(line):
    assert zero_moments(f"import time\nnow = time.monotonic()\n{line}\n") == []

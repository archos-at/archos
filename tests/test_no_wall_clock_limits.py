from __future__ import annotations

import ast
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CLOCKS = {"monotonic", "perf_counter", "process_time", "thread_time"}
REMEDY = (
    "a time limit counts the wait for a core, so it fails on a busy runner for whoever merges next. "
    "Count the work, wait for the event, or move an injected clock instead"
)


def _reads_clock(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and getattr(node.func, "attr", getattr(node.func, "id", None)) in CLOCKS


def _is_duration(node: ast.AST, durations: set[str]) -> bool:
    if isinstance(node, ast.Name):
        return node.id in durations
    return any(
        isinstance(n, ast.BinOp)
        and isinstance(n.op, ast.Sub)
        and _reads_clock(n.left)
        and not isinstance(n.right, ast.Constant)
        for n in ast.walk(node)
    )


def _limits(function: ast.AST) -> list[int]:
    durations = {
        target.id
        for node in ast.walk(function)
        if isinstance(node, ast.Assign) and _is_duration(node.value, set())
        for target in node.targets
        if isinstance(target, ast.Name)
    }
    found = []
    for node in ast.walk(function):
        if not isinstance(node, ast.Assert):
            continue
        for compare in (n for n in ast.walk(node.test) if isinstance(n, ast.Compare)):
            sides = [compare.left, *compare.comparators]
            for op, left, right in zip(compare.ops, sides, sides[1:], strict=False):
                bounded = {ast.Lt: [left], ast.LtE: [left], ast.Gt: [right], ast.GtE: [right], ast.Eq: [left, right]}
                if any(_is_duration(side, durations) for side in bounded.get(type(op), [])):
                    found.append(node.lineno)
    return found


def time_limits(source: str) -> list[int]:
    if not any(f"{clock}()" in source for clock in CLOCKS):
        return []
    functions = [n for n in ast.walk(ast.parse(source)) if isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef)]
    return sorted({line for function in functions for line in _limits(function)})


def _test_files() -> list[Path]:
    listed = subprocess.run(
        ["git", "ls-files", "*test_*.py", "*conftest.py", "*/agent_testing/*.py"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    return [ROOT / name for name in listed if (ROOT / name).is_file()]


def test_no_test_asserts_how_long_something_took():
    limits = [
        f"{path.relative_to(ROOT)}:{line}" for path in _test_files() for line in time_limits(path.read_text("utf-8"))
    ]
    assert limits == [], REMEDY


@pytest.mark.parametrize(
    "body",
    [
        "started = time.monotonic()\n    assert time.monotonic() - started < 0.5",
        "started = time.perf_counter()\n    elapsed = time.perf_counter() - started\n    assert elapsed < 1",
        "elapsed = process_time() - started\n    assert 1 > elapsed",
        "assert time.monotonic() - started == pytest.approx(0.2)",
        "assert asked and time.thread_time() - started <= 3",
    ],
)
def test_a_time_limit_is_found(body):
    assert time_limits(f"async def test_x():\n    {body}\n") != []


@pytest.mark.parametrize(
    "body",
    [
        "assert time.monotonic() - started >= 0.2",
        "assert time.monotonic() < deadline",
        "assert elapsed < 3",
        "decided = ask(deadline=time.monotonic() - 1)\n    assert decided == [None]",
    ],
)
def test_a_lower_bound_and_a_hang_guard_are_not(body):
    assert time_limits(f"def test_x():\n    {body}\n") == []

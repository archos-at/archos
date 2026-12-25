from __future__ import annotations

import functools
import os
import subprocess
import sys
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from coverage import Coverage
from coverage import CoverageData

from agent_testing.shared_results import worked_out_once

Lines = dict[str, set[int]]

_charging = threading.Lock()
_measuring = threading.local()


def recording_of_this_test() -> Coverage | None:
    testmon = sys.modules.get("testmon.testmon_core")
    stack = testmon.TestmonCollector.coverage_stack if testmon else []
    current = Coverage.current()
    return current if stack and current is stack[-1] else None


def _charge(lines: Lines) -> None:
    for frame in getattr(_measuring, "frames", []):
        for path, ran in lines.items():
            frame.setdefault(path, set()).update(ran)
    recording = recording_of_this_test()
    if recording is None or not lines:
        return
    with _charging:
        recording.get_data().add_lines(lines)


def _listed(patterns: list[str] | None) -> str:
    return "".join(f"\n    {pattern}" for pattern in patterns or ())


def _child_config(recording: Coverage, data_file: Path) -> str:
    run = recording.config
    return (
        f"[run]\ndata_file = {data_file}\nparallel = true\n"
        f"include ={_listed(run.run_include)}\nomit ={_listed(run.run_omit)}\n"
    )


def _child_lines(directory: Path) -> Lines:
    lines: Lines = {}
    for data_file in directory.glob("child.coverage.*"):
        data = CoverageData(str(data_file))
        data.read()
        for path in data.measured_files():
            lines.setdefault(path, set()).update(data.lines(path) or ())
    return lines


def run_python(args: list[str], *, check: bool, **options: Any) -> subprocess.CompletedProcess[str]:
    recording = recording_of_this_test()
    if recording is None:
        return subprocess.run([sys.executable, *args], check=check, **options)
    with tempfile.TemporaryDirectory(prefix="measured-child-") as name:
        directory = Path(name)
        config = directory / "child.coveragerc"
        config.write_text(_child_config(recording, directory / "child.coverage"), encoding="utf-8")
        env = {**(options.pop("env", None) or os.environ), "COVERAGE_PROCESS_START": str(config)}
        done = subprocess.run([sys.executable, *args], check=check, env=env, **options)
        measured = any(directory.glob("child.coverage.*"))
        lines = _child_lines(directory)
    if not measured and done.returncode == 0:
        raise RuntimeError(
            "the child ran unmeasured: coverage's .pth hook (COVERAGE_PROCESS_START) is not in this interpreter, "
            "so testmon would not tie this test to the code the child ran"
        )
    _charge(lines)
    return done


def _with_its_lines[R](work: Callable[[], R]) -> tuple[R, Lines]:
    frames = _measuring.__dict__.setdefault("frames", [])
    frames.append({})
    try:
        value = work()
    finally:
        lines = frames.pop()
    return value, lines


def measured_once[**P, R](function: Callable[P, R]) -> Callable[P, R]:
    results: dict[Any, tuple[R, Lines]] = {}
    code = function.__code__

    @functools.wraps(function)
    def cached(*args: P.args, **kwargs: P.kwargs) -> R:
        key = (args, tuple(sorted(kwargs.items())))
        if key not in results:
            name = f"{code.co_filename}:{code.co_firstlineno}{key}"
            results[key] = worked_out_once(name, lambda: _with_its_lines(lambda: function(*args, **kwargs)))
        value, lines = results[key]
        _charge(lines)
        return value

    return cached

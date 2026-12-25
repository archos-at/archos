from __future__ import annotations

import os
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = (ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8")
LIMITS = "def share(value):\n    return value if 0 <= value <= 1 else None\n"
PROJECT = {
    "pytest.ini": "[pytest]\npythonpath = .\n",
    "limits.py": LIMITS,
    "test_limits.py": (
        "from limits import share\n\n\ndef test_one():\n    assert share(0.5)\n\n\n"
        "def test_two():\n    assert share(0.25)\n"
    ),
}
TIED = """
    SELECT DISTINCT test_execution.test_name FROM test_execution
    JOIN test_execution_file_fp ON test_execution_file_fp.test_execution_id = test_execution.id
    JOIN file_fp ON file_fp.id = test_execution_file_fp.fingerprint_id
    WHERE file_fp.filename = 'limits.py'
"""


def _trace_env() -> dict[str, str]:
    name, _, setting = re.search(r"^  TESTMON_TRACE: (\S+)$", BACKEND, re.MULTILINE).group(1).partition("=")
    return {name: setting}


def test_the_recording_traces_with_the_c_tracer() -> None:
    assert _trace_env() == {"COVERAGE_CORE": "ctrace"}
    assert "TESTMON_ENV: '{{.TESTMON_TRACE}} " in BACKEND


def test_a_second_test_that_runs_a_line_is_tied_to_it_too(tmp_path: Path) -> None:
    for name, text in PROJECT.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    data = tmp_path / ".testmondata"
    subprocess.run(
        [sys.executable, "-m", "pytest", "-p", "no:xdist", "-p", "no:cacheprovider", "--testmon-forceselect"],
        cwd=tmp_path,
        env={**os.environ, **_trace_env(), "TESTMON_DATAFILE": str(data)},
        capture_output=True,
        check=True,
    )
    with sqlite3.connect(data) as connection:
        tied = {name for (name,) in connection.execute(TIED)}
    assert tied == {"test_limits.py::test_one", "test_limits.py::test_two"}

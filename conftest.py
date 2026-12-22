from __future__ import annotations

import shutil
import subprocess

import pytest
import venv_state

MISSING_MODULE = "ModuleNotFoundError"


def pytest_configure(config: pytest.Config) -> None:
    if hasattr(config, "workerinput"):
        return
    if found := venv_state.problems():
        raise pytest.UsageError(venv_state.explain(found))


def pytest_terminal_summary(terminalreporter: pytest.TerminalReporter) -> None:
    reports = terminalreporter.getreports("error") + terminalreporter.getreports("failed")
    if not any(MISSING_MODULE in report.longreprtext for report in reports) or not shutil.which("uv"):
        return
    checked = subprocess.run(
        ["uv", "sync", "--check", "--frozen", "--group", "dev"],
        cwd=venv_state.ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if checked.returncode != 0:
        terminalreporter.section("the venv is behind uv.lock")
        terminalreporter.write_line(
            "A module above is missing because uv.lock moved and .venv did not. Fix: task setup"
        )

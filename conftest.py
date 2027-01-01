from __future__ import annotations

import gc
import os
import shutil
import sqlite3
import subprocess
import sys
from typing import Any

import pytest
import venv_state
import xdist_workers

MISSING_MODULE = "ModuleNotFoundError"
_connect = sqlite3.connect


def _connect_without_disk_syncs(*args: Any, **kwargs: Any) -> sqlite3.Connection:
    connection = _connect(*args, **kwargs)
    connection.execute("PRAGMA synchronous=OFF")
    return connection


sqlite3.connect = sqlite3.dbapi2.connect = _connect_without_disk_syncs


@pytest.fixture(autouse=True)
def _metadata_store_ends_with_its_test():
    before = getattr(sys.modules.get("agent.knowledge.factory"), "_document_metadata_store", None)
    yield
    if factory := sys.modules.get("agent.knowledge.factory"):
        factory._document_metadata_store = before


@pytest.hookimpl(optionalhook=True)
def pytest_xdist_auto_num_workers(config: pytest.Config) -> int | None:
    return xdist_workers.auto_workers(config.option.numprocesses, os.environ)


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


# 2026-12-22: re-scanning what the imports leave behind was 8 of a shard's 15 s of collection.
gc.disable()


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    # Not the arguments' order: pytest loses a nested conftest.py's fixtures when they mix folders.
    if not os.environ.get("HEAVIEST_FILE_FIRST"):
        return
    sys.path.insert(0, str(venv_state.ROOT / "ci"))
    from test_shard import heaviest_first

    files = {item.nodeid.partition("::")[0] for item in items}
    place = {file: index for index, file in enumerate(heaviest_first(sorted(files)))}
    items.sort(key=lambda item: place[item.nodeid.partition("::")[0]])


def pytest_collection_finish() -> None:
    gc.freeze()
    gc.enable()

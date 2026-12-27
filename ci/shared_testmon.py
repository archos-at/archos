#!/usr/bin/env python3

from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import sqlite3
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUITES = ("core", "api", "sources")
KEPT_DAYS = 14
RECORDING = "measured-children"

TIED = """
    SELECT DISTINCT test_execution.test_name FROM test_execution
    JOIN test_execution_file_fp ON test_execution_file_fp.test_execution_id = test_execution.id
    JOIN file_fp ON file_fp.id = test_execution_file_fp.fingerprint_id
    WHERE file_fp.filename IN (SELECT value FROM json_each(?))
"""


def directory_for(common_dir: Path, packages: str, python: str) -> Path:
    key = hashlib.sha256(f"{RECORDING}\0{packages}\0{python}".encode()).hexdigest()[:16]
    return common_dir / "testmon" / key


def clone_directory(root: Path = ROOT) -> Path:
    from testmon.common import drop_patch_version
    from testmon.common import get_system_packages

    common = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    return directory_for(Path(common), drop_patch_version(get_system_packages()), platform.python_version())


def database(directory: Path, suite: str) -> Path:
    return directory / f".testmondata-{suite}"


def recorded(directory: Path) -> bool:
    return all(database(directory, suite).is_file() for suite in SUITES)


def keep(directory: Path, now: float, kept_days: int = KEPT_DAYS) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    os.utime(directory, (now, now))
    for other in directory.parent.iterdir():
        if other != directory and other.is_dir() and now - other.stat().st_mtime > kept_days * 86400:
            shutil.rmtree(other, ignore_errors=True)


def tests_tied_to_database(path: Path, files: set[str]) -> set[str]:
    names = sorted(files)
    if not names or not path.is_file():
        return set()
    with sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=60) as connection:
        rows = connection.execute(TIED, (json.dumps(names),)).fetchall()
    return {name.partition("::")[0] for (name,) in rows}


def tests_tied_to(directory: Path, files: set[str], root: Path = ROOT) -> set[str]:
    """Every checkout of the clone records here, so a test only another branch has is left out."""
    tied = {test for suite in SUITES for test in tests_tied_to_database(database(directory, suite), files)}
    return {test for test in tied if (root / test).is_file()}

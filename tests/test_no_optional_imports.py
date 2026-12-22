from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIPS = re.compile(r"importorskip\(\s*[\"']([\w.]+)")
# The spatial engine is an extra; the agent-engine job fails on a suite that skipped without it.
OPTIONAL = {"ifc_spatial"}


def test_a_missing_package_fails_a_test_instead_of_skipping_it():
    listed = subprocess.run(
        ["git", "ls-files", "*test_*.py", "*conftest.py"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.split()
    skipped = [
        f"{name}: {package}"
        for name in listed
        if name != "packages/knowledge-layer/tests/test_qdrant_import_boundary.py" and (ROOT / name).is_file()
        for package in SKIPS.findall((ROOT / name).read_text("utf-8"))
        if package.split(".")[0] not in OPTIONAL
    ]
    assert skipped == [], "importorskip hides the tests of a dropped dependency: import the package"

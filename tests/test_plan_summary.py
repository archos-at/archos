from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("plan_summary", ROOT / "ci" / "plan_summary.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(("py_mode", "warned"), [("full", True), ("select", False)])
def test_a_light_run_says_how_to_get_the_full_suite_and_when_it_has_no_python_tests(mod, py_mode, warned):
    text = mod.render(
        {
            "EVENT": "pull_request",
            "DEPTH": "light",
            "DEPTH_REASON": "a pull request into develop",
            "PY_MODE": py_mode,
            "TIERS": json.dumps({"backend": "true"}),
        }
    )

    assert "**Light run** (a pull request into develop)" in text
    assert "`ci:full`" in text
    assert ("No Python tests in this run" in text) is warned

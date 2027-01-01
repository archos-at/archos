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


def test_a_light_run_says_what_it_leaves_out_and_how_to_get_it(mod):
    text = mod.render(
        {
            "EVENT": "pull_request",
            "DEPTH": "light",
            "DEPTH_REASON": "a pull request into develop",
            "TIERS": json.dumps({"backend": "true"}),
        }
    )

    assert "**Light run** (a pull request into develop)" in text
    assert "image builds" in text and "`ci:full`" in text
    assert "whole backend suite" not in text and "Runs here anyway" not in text


def test_a_light_run_says_when_the_backend_suite_is_partial_and_what_it_kept(mod):
    text = mod.render(
        {
            "EVENT": "pull_request",
            "DEPTH": "light",
            "PY_MODE": "full",
            "KEEP": '["chat-path"]',
            "TIERS": json.dumps({"backend": "true"}),
        }
    )

    assert "Not the whole backend suite" in text and "touches its tests: chat-path." in text

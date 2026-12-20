from __future__ import annotations

import re
from pathlib import Path

import pytest

from agent.stages import iter_stages

_MIRROR = Path("apps/workspace/bff/workos/feature-flags.ts")


@pytest.fixture(scope="module")
def mirror_source() -> str:
    if not _MIRROR.is_file():
        pytest.skip("frontend not present in this checkout")
    return _MIRROR.read_text(encoding="utf-8")


def _mirrored_stages(source: str) -> dict[str, str]:
    block = re.search(
        r"POST_ANSWER_STAGE_FLAGS:\s*readonly PostAnswerStageFlag\[\]\s*=\s*\[(.*?)\n\]", source, re.DOTALL
    )
    assert block, "the POST_ANSWER_STAGE_FLAGS registry was not found in the frontend mirror"
    entries = re.findall(r"id:\s*'([^']+)',\s*\n(?:\s*//[^\n]*\n)*\s*flag:\s*'([^']+)'", block.group(1))
    return dict(entries)


def _flagged() -> dict[str, str]:
    return {spec.id: spec.flag_slug for spec in iter_stages() if spec.flag_slug is not None}


def test_every_declared_stage_can_be_switched_on(mirror_source: str):
    assert set(_mirrored_stages(mirror_source)) == set(_flagged())


def test_each_stage_is_gated_by_the_slug_it_declares(mirror_source: str):
    assert _flagged() == _mirrored_stages(mirror_source)


def test_only_the_answer_check_runs_without_a_flag():
    assert {spec.id for spec in iter_stages() if spec.flag_slug is None} == {"confidence"}


def test_the_mirror_actually_parses(mirror_source: str):
    mirrored = _mirrored_stages(mirror_source)
    assert len(mirrored) >= 2
    assert all(mirrored.values())

from __future__ import annotations

import json
from pathlib import Path

from agent import profile_names

REPO = Path(__file__).resolve().parents[4]
NAMES_JSON = REPO / "apps/workspace/bff/project-profile/legacy-names.json"


def test_the_tokens_are_the_json_the_typescript_side_reads() -> None:
    assert profile_names.LEGACY_PROFILE_TOKENS == json.loads(NAMES_JSON.read_text(encoding="utf-8"))["tokens"]


def test_tokens_are_renamed_by_their_key_and_other_words_pass() -> None:
    assert profile_names.normalize_profile_token("federal_state", "wien") == "vienna"
    assert profile_names.normalize_profile_token("federal_state", "salzburg") == "salzburg"
    assert profile_names.normalize_profile_token("project_name", "wien") == "wien"

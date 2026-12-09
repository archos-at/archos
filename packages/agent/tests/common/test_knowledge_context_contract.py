from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from agent.common.knowledge_context import parse_knowledge_context

ROOT = Path(__file__).parents[4]
SCHEMA = json.loads(
    (ROOT / "apps" / "workspace" / "tests" / "fixtures" / "knowledge-context.schema.json").read_text(encoding="utf-8")
)
TURN_LAW = json.loads(
    (ROOT / "tests" / "fixtures" / "base-knowledge" / "turn_law_austria.json").read_text(encoding="utf-8")
)
VALIDATOR = Draft202012Validator({**SCHEMA, "$ref": "#/$defs/KnowledgeContext"})


def _context(land: str) -> dict[str, Any]:
    return TURN_LAW[land]["knowledgeContext"]


@pytest.mark.parametrize("land", sorted(TURN_LAW))
def test_every_land_s_context_is_what_the_schema_allows(land: str) -> None:
    errors = [error.message for error in VALIDATOR.iter_errors(_context(land))]
    assert errors == []


@pytest.mark.parametrize("land", sorted(TURN_LAW))
def test_the_agent_parses_every_use_and_keeps_the_gate(land: str) -> None:
    raw = _context(land)
    parsed = parse_knowledge_context(raw)
    assert parsed.gate == raw["gate"]["state"]
    assert len(parsed.uses) == len(raw["uses"])
    assert [(use.work_id, use.role, use.qualifier) for use in parsed.uses] == [
        (use["workId"], use["role"], use["qualifier"]) for use in raw["uses"]
    ]
    assert [len(use.source_refs) for use in parsed.uses] == [len(use["sourceRefs"]) for use in raw["uses"]]
    assert parsed.text == raw["text"]

from __future__ import annotations

import json
from pathlib import Path

from langgraph.store.memory import InMemoryStore

from agent.core.deep.backend import chat_backend
from agent.tools.documents.tools import chat_filesystem

PROMPT = Path(__file__).resolve().parents[4] / "packages/agent/src/agent/core/prompts/chat_static_deep.md"

MAX_DESCRIPTION_TOKENS = 1_890
MAX_SCHEMA_TOKENS = 1_260
MAX_EVIDENCE_SECTION_TOKENS = 500
MAX_EVIDENCE_RULES = 7


def _estimate(text: str) -> int:
    return len(text) // 4


def _own_file_tools() -> list:
    return list(chat_filesystem(chat_backend(InMemoryStore()), evict_tokens=20_000).tools)


def _schema(tool) -> str:
    schema = tool.tool_call_schema.model_json_schema()
    schema.pop("description", None)
    return json.dumps(schema, ensure_ascii=False)


def test_the_chat_binds_only_the_verbs_of_its_own_files():
    names = sorted(tool.name for tool in _own_file_tools())
    assert names == sorted(["ls", "glob", "grep", "read_file", "write_file", "edit_file"])


def test_the_own_file_tool_surface_stays_within_the_slice_six_budget():
    tools = _own_file_tools()
    descriptions = sum(_estimate(tool.description) for tool in tools)
    schemas = sum(_estimate(_schema(tool)) for tool in tools)
    assert descriptions <= MAX_DESCRIPTION_TOKENS, f"descriptions {descriptions} > {MAX_DESCRIPTION_TOKENS}"
    assert schemas <= MAX_SCHEMA_TOKENS, f"schemas {schemas} > {MAX_SCHEMA_TOKENS}"


def test_the_evidence_rules_stay_within_their_budget():
    evidence = PROMPT.read_text(encoding="utf-8").split("\n<evidence>\n")[1].split("\n</evidence>")[0]
    rules = [line for line in evidence.splitlines() if line.startswith("- ")]
    assert 1 <= len(rules) <= MAX_EVIDENCE_RULES
    assert _estimate(evidence) <= MAX_EVIDENCE_SECTION_TOKENS

from __future__ import annotations

from pathlib import Path

import yaml

from agent.common.data_source_registry import with_declared_tools
from agent.common.door_operations import HANDLES
from agent.common.door_operations import member_named
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import ThroughMounts
from agent.common.tool_declaration import declared
from agent.common.tool_declaration import declared_tools
from agent.common.tool_declaration import qualified_tool_name

CONFIG = Path(__file__).resolve().parents[4] / "configs" / "config_oib_openrouter.yml"

PASSAGE_TOOLS = {
    "knowledge_search",
    "read_passage",
    "law_lookup",
    "cross_project_search",
    "cross_project_brief",
}


def _sources() -> list[dict]:
    config = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))
    return with_declared_tools(config["functions"]["data_sources"]["sources"])


def _source_tools() -> set[str]:
    return {tool for source in _sources() for tool in source.get("tools") or []}


def test_every_tool_that_returns_passages_is_a_data_source():
    door_reads = {name: member_named(name) for name in PASSAGE_TOOLS & HANDLES}
    sources = {source["id"] for source in _sources()}
    unsourced = {
        name
        for name, member in door_reads.items()
        if not (member and member.evidence and member.evidence.source in sources)
    }
    missing = (PASSAGE_TOOLS - HANDLES) - _source_tools() | unsourced

    assert not missing, (
        f"These tools return citable passages but are no data source, so nothing they find is cited: {missing}"
    )


def declared_chat_tool(name: str):
    return declared(qualified_tool_name(name).split("__", 1)[0])


def test_every_chat_tool_says_whether_it_is_evidence_and_why_not():
    for declaration in declared_tools():
        evidence = declaration.evidence
        assert isinstance(evidence, Source | NotASource | ThroughMounts), declaration.name
        if not isinstance(evidence, Source):
            assert evidence.reason.strip(), f"{declaration.name}: say why its output is never a cited passage"


def test_a_tool_that_is_not_a_source_is_in_no_data_source():
    not_sources = {declaration.name for declaration in declared_tools() if not isinstance(declaration.evidence, Source)}

    assert not (_source_tools() & not_sources)


def test_records_come_from_the_door_operations_for_other_projects():
    from agent.common.door_operations import DOOR_OPERATIONS
    from agent.core.retrieval_attempts import record_tools

    stale = {name for name in record_tools() if not ((found := declared_chat_tool(name)) and found.chat)} | (
        record_tools() - _source_tools()
    )
    door = {name for name, member in DOOR_OPERATIONS.items() if member.evidence and member.evidence.records}

    assert door == {"cross-project-search", "cross-project-brief"}
    assert not stale, f"{stale} in record_tools() is no data-source tool the chat binds"

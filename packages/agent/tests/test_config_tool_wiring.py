from pathlib import Path

import pytest
import yaml

from agent.common.backend_tools import is_backend_read_tool
from agent.common.data_source_registry import with_declared_tools
from agent.common.door_operations import DOOR_OPERATIONS
from agent.common.door_operations import door_source_ids
from agent.common.tool_declaration import chat_tool_refs

CONFIG = Path(__file__).resolve().parents[3] / "configs" / "config_oib_openrouter.yml"


@pytest.fixture(scope="module")
def config() -> dict:
    return yaml.safe_load(CONFIG.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def functions(config: dict) -> dict:
    return config["functions"]


def _tools(config: dict, agent: str) -> list[str]:
    return list(config["functions"][agent].get("tools") or chat_tool_refs())


def _sources(config: dict) -> dict[str, dict]:
    return {source["id"]: source for source in with_declared_tools(config["functions"]["data_sources"]["sources"])}


@pytest.mark.parametrize("agent", ["shallow_research_agent"])
def test_every_tool_an_agent_lists_is_declared(config: dict, functions: dict, agent: str):
    groups = config.get("function_groups") or {}
    missing = [name for name in _tools(config, agent) if name not in functions and name not in groups]
    assert missing == [], f"{agent} lists tools that no `functions:` or `function_groups:` entry declares: {missing}"


def test_the_chat_binds_no_named_tool_for_a_door_operation(config: dict):
    assert set(config["function_groups"]) == {"canvas", "workspace"}
    assert config["function_groups"]["workspace"]["_type"] == "workspace_tools"
    assert config["function_groups"]["workspace"]["memory_judge_llm"] in config["llms"]


def test_the_chat_works_the_review_canvas_as_one_function_group(config: dict):
    assert config["function_groups"]["canvas"]["_type"] == "document_canvas"
    assert "canvas" in _tools(config, "shallow_research_agent")


@pytest.mark.parametrize("agent", ["shallow_research_agent"])
def test_the_agent_can_see_a_plan_and_not_only_its_caption(config: dict, agent: str):
    assert "look" not in _tools(config, agent), "the chat's look is the door's document-look (one-client step 4)"
    assert "workspace" in _tools(config, agent)
    assert DOOR_OPERATIONS["document-look"].name == "look"
    assert is_backend_read_tool("look")


def test_the_look_tool_is_declared_with_its_own_type(functions: dict):
    entry = functions.get("look")
    assert entry is not None, "look must be declared under `functions:`"
    assert entry["_type"] == "look"


def test_the_intake_agent_does_not_look(functions: dict):
    assert "look" not in functions["project_intake_agent"]["tools"]


def test_the_chat_agent_reaches_knowledge_and_the_law(config: dict):
    shallow = set(_tools(config, "shallow_research_agent"))
    assert "knowledge_search" not in shallow, "the chat's knowledge_search is the door's knowledge-search"
    assert {"knowledge-search", "document-look", "law-lookup"} <= set(DOOR_OPERATIONS)
    assert is_backend_read_tool("knowledge_search")


def test_the_chat_agent_reads_the_law_through_the_door_and_the_door_runs_the_native_lookup(config: dict):
    shallow = set(_tools(config, "shallow_research_agent"))
    assert "law_lookup" not in shallow, "the chat's law_lookup is the door's law-lookup (one-client step 4)"
    assert "workspace" in shallow
    assert is_backend_read_tool("law_lookup")


def test_the_chat_surface_reaches_the_law_through_one_tool(config: dict, functions: dict):
    entry = functions.get("law_lookup")
    assert entry is not None, "law_lookup must be declared under `functions:`"
    assert entry["_type"] == "law_lookup"
    assert entry["tool_name"] == "law_lookup"
    shallow = set(_tools(config, "shallow_research_agent"))
    assert shallow.isdisjoint({"ris_lookup_tool", "ris_search_tool", "ris_fetch_tool", "ris_catalog_lookup_tool"})


def test_every_law_tool_resolves_to_a_data_source(config: dict):
    sources = _sources(config)
    assert {"ris_search_tool", "ris_fetch_tool", "ris_catalog_lookup_tool"} <= set(sources["ris"]["tools"])
    assert "ris" in door_source_ids()


def test_the_chat_agent_can_show_a_file_and_not_only_cite_it(config: dict):
    assert "surface_documents" in _tools(config, "shallow_research_agent")


def test_the_locator_and_the_files_are_declared_and_reached_through_the_door(config: dict, functions: dict):
    for name in ("read_passage", "files_browse"):
        entry = functions.get(name)
        assert entry is not None, f"{name} must be declared under `functions:`"
        assert entry["_type"] == name
        assert entry["knowledge_search"] == "knowledge_search"
        assert name not in _tools(config, "shallow_research_agent")
    assert "filesystem" not in config["functions"]["shallow_research_agent"]


def test_the_agent_learns_a_card_shape_without_a_round_trip(config: dict):
    assert "describe_card" not in _tools(config, "shallow_research_agent")


def test_the_locator_shares_the_searchs_collection_scope(functions: dict):
    assert functions["read_passage"]["knowledge_search"] == "knowledge_search"


def test_the_locator_resolves_to_a_data_source(config: dict):
    sources = _sources(config)
    assert "read_passage" in sources["knowledge_layer"]["tools"]

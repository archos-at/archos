from unittest.mock import MagicMock

import pytest

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.data_sources import filter_tools_by_sources
from agent.common.data_sources import parse_data_sources


@pytest.fixture(autouse=True)
def _setup_registry():
    reset_registry()

    populate_from_config(
        [
            {
                "id": "web_search",
                "name": "Web Search",
                "description": "Search the web for real-time information.",
                "tools": ["web_search", "web_search", "tavily_search"],
            },
            {
                "id": "knowledge_layer",
                "name": "Knowledge Base",
                "description": "Search uploaded documents and files.",
                "tools": ["knowledge_search", "knowledge_retrieval"],
            },
            {
                "id": "scholar_search",
                "name": "Academic Papers",
                "description": "Search academic papers.",
                "tools": ["scholar_search_tool"],
            },
        ]
    )

    yield
    reset_registry()


class TestParseDataSources:
    def test_parse_none_returns_none(self):
        assert parse_data_sources(None) is None

    def test_parse_empty_list_returns_empty_list(self):
        assert parse_data_sources([]) == []

    def test_parse_list_with_whitespace(self):
        result = parse_data_sources(["  web_search  ", " confluence ", "sharepoint"])
        assert result == ["web_search", "confluence", "sharepoint"]

    def test_parse_comma_separated_with_spaces(self):
        result = parse_data_sources("web_search, confluence , sharepoint")
        assert result == ["web_search", "confluence", "sharepoint"]

    def test_parse_unsupported_type_returns_none(self):
        assert parse_data_sources(123) is None
        assert parse_data_sources({"key": "value"}) is None
        assert parse_data_sources(object()) is None


class TestFilterToolsBySourcesBasic:
    def test_filter_none_sources_returns_all(self):
        tools = [MagicMock(name="tool1"), MagicMock(name="tool2")]
        result = filter_tools_by_sources(tools, None)
        assert result == tools

    def test_filter_empty_sources_keeps_unmapped_tools(self):
        web_tool = MagicMock()
        web_tool.name = "web_search"
        knowledge_tool = MagicMock()
        knowledge_tool.name = "knowledge_search"
        calculator = MagicMock()
        calculator.name = "calculator"
        result = filter_tools_by_sources([web_tool, knowledge_tool, calculator], [])
        assert result == [calculator]


class TestFilterToolsBySourcesKnowledgeLayer:
    def test_filter_knowledge_layer_includes_knowledge_tools(self):
        knowledge_tool = MagicMock()
        knowledge_tool.name = "knowledge_search"
        web_tool = MagicMock()
        web_tool.name = "web_search"

        result = filter_tools_by_sources([knowledge_tool, web_tool], ["knowledge_layer"])
        assert knowledge_tool in result
        assert web_tool not in result


class TestFilterToolsBySourcesMixed:
    def test_filter_source_ids_are_case_insensitive(self):
        web_tool = MagicMock()
        web_tool.name = "web_search"

        result = filter_tools_by_sources([web_tool], ["WEB_SEARCH"])
        assert web_tool in result

from __future__ import annotations

import sys
import types
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from tavily_web_search.page import TavilyWebPageToolConfig
from tavily_web_search.page import tavily_web_page

from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry

FOUND = "https://maker.example.com/data-sheet"


@pytest.fixture(autouse=True)
def _web_source():
    reset_registry()
    populate_from_config([{"id": "web_search", "name": "Web", "tools": ["web_search", "read_web_page"]}])
    yield
    reset_registry()


@tool(description="Search the web.")
def web_search(question: str) -> str:
    return f'<Document href="{FOUND}">\n<title>\nData sheet\n</title>\nAn excerpt\n</Document>'


async def test_a_page_the_turn_s_own_search_found_can_be_read_in_the_next_round(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-test")
    extract = MagicMock()
    extract.ainvoke = AsyncMock(return_value={"results": [{"raw_content": "The exception in full."}]})
    module = types.ModuleType("langchain_tavily")
    module.TavilyExtract = MagicMock(return_value=extract)
    monkeypatch.setitem(sys.modules, "langchain_tavily", module)

    async with tavily_web_page(TavilyWebPageToolConfig(), MagicMock()) as info:

        @tool(description="Read a web page.")
        async def read_web_page(url: str) -> str:
            return await info.single_fn(info.input_schema(url=url))

        model = ScriptedChatModel(
            script=[
                AIMessage(content="", tool_calls=[{"name": "web_search", "args": {"question": "q"}, "id": "s1"}]),
                AIMessage(content="", tool_calls=[{"name": "read_web_page", "args": {"url": FOUND}, "id": "r1"}]),
                AIMessage(content="The exception applies."),
            ]
        )
        await deep_harness(model, [web_search, read_web_page]).turn("Does the exception apply?")

    (page,) = [m for m in model.requests[-1] if isinstance(m, ToolMessage) and m.tool_call_id == "r1"]
    assert "The exception in full." in str(page.content)
    assert "[S" in str(page.content)

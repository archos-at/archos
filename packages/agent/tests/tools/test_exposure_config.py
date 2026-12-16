from __future__ import annotations

import json

import pytest
from agent_testing.door_catalog import exposure_of_route
from agent_testing.exposure import CHAT_AGENT
from agent_testing.exposure import CONFIG
from agent_testing.exposure import EXPOSURE
from agent_testing.exposure import chat_tool_names


@pytest.fixture(scope="module")
def exposure() -> dict[str, dict]:
    return json.loads(EXPOSURE.read_text(encoding="utf-8"))["operations"]


def test_every_native_tool_the_config_names_is_one_the_chat_agent_has(exposure: dict[str, dict]) -> None:
    tools = chat_tool_names()
    natives = {
        name: entry["agent"].removeprefix("native:")
        for name, entry in exposure.items()
        if isinstance(entry["agent"], str) and entry["agent"].startswith("native:")
    }
    assert natives, "the config names no native tool: the fixture is not the one this test reads"
    unknown = {
        name: tool
        for name, tool in natives.items()
        if tool not in tools and (exposure_of_route(tool) or {}).get("agent") is not True
    }
    assert unknown == {}, f"not in {CHAT_AGENT}'s tools of {CONFIG.name}: {unknown}"


def test_the_tool_list_reader_sees_the_canvas_group() -> None:
    assert {"annotation_list", "presence"} <= chat_tool_names()


def test_the_door_looks_with_the_tool_agent_looks_with(exposure: dict[str, dict]) -> None:
    assert exposure["document-look"]["agent"] is True, (
        "the chat's look is the door's document-look (one-client step 4), run by call_operation like any client's"
    )
    assert exposure["document-look"]["external"] is True
    assert "knowledge-image-view" not in exposure
    assert "look" not in chat_tool_names()

from __future__ import annotations

import json

import pytest
from agent_testing.exposure import CHAT_AGENT
from agent_testing.exposure import EXPOSURE
from agent_testing.exposure import chat_tool_names


@pytest.fixture(scope="module")
def exposure() -> dict[str, dict]:
    return json.loads(EXPOSURE.read_text(encoding="utf-8"))["operations"]


def test_no_operation_is_held_back_for_a_native_tool_of_the_chat_agent(exposure: dict[str, dict]) -> None:
    natives = {
        name: entry["agent"]
        for name, entry in exposure.items()
        if isinstance(entry["agent"], str) and entry["agent"].startswith("native:")
    }
    assert natives == {}, f"{CHAT_AGENT} reads these through the door like every agent: {natives}"
    assert exposure["files-browse"]["agent"] is True
    assert exposure["passage-read"]["agent"] is True


def test_the_tool_list_reader_sees_the_canvas_group() -> None:
    assert {"annotation_list", "presence"} <= chat_tool_names()


def test_the_door_looks_with_the_tool_agent_looks_with(exposure: dict[str, dict]) -> None:
    assert exposure["document-look"]["agent"] is True, (
        "the chat's look is the door's document-look (one-client step 4), run by call_operation like any client's"
    )
    assert exposure["document-look"]["external"] is True
    assert "knowledge-image-view" not in exposure
    assert "look" not in chat_tool_names()

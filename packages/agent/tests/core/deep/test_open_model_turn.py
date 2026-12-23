from __future__ import annotations

import json
from pathlib import Path

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common.message_utils import content_to_text
from agent.turn import context_client

RENDERED = Path(__file__).parents[5] / "apps/workspace/tests/fixtures/workspace/rendered.json"
BLOCK = json.loads(RENDERED.read_text(encoding="utf-8"))
OPEN_MODEL, CHANGES = BLOCK["openModelLine"], BLOCK["modelChangesHeader"]
TAKEN_BACK = f'{OPEN_MODEL}\n{CHANGES}\n- c1 · "10 walls" · applied, then TAKEN BACK by the person'
WORDS = AIMessage(content="10 Wände erhalten den Aufbau AW 38.")


@tool(description="Run one operation.")
def call_operation(name: str, input: dict) -> str:
    return "Waits for the person."


async def asked(workspace: str | None) -> ScriptedChatModel:
    model = ScriptedChatModel(script=[WORDS])
    await deep_harness(model, [call_operation]).turn("Gib allen Wänden AW 38.", workspace_block=workspace)
    return model


async def test_an_answer_beside_an_open_model_is_the_model_s_own_and_asked_for_once() -> None:
    model = await asked(TAKEN_BACK)
    assert len(model.requests) == 1


async def test_the_open_model_reaches_the_turn_as_a_fact_in_its_note() -> None:
    model = await asked(TAKEN_BACK)
    first = "".join(content_to_text(message.content) for message in model.requests[0])
    assert OPEN_MODEL in first and CHANGES in first


@pytest.mark.parametrize("workspace", [None, OPEN_MODEL, TAKEN_BACK])
async def test_the_tools_are_the_same_whatever_is_open_in_archicad(workspace: str | None) -> None:
    alone, beside = await asked(None), await asked(workspace)
    assert beside.tool_payloads == alone.tool_payloads


def test_the_largest_block_the_workspace_writes_is_never_cut() -> None:
    assert BLOCK["largestWorkspaceChars"] <= context_client.WORKSPACE_MAX_CHARS


def test_a_cut_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    long = "x" * (context_client.WORKSPACE_MAX_CHARS + 1)
    data = {"projectContext": None, "projectMemory": None, "orgInstructions": None, "workspace": f"kept\n{long}"}
    assert context_client._parse_blocks({"data": data}).workspace == "kept"
    assert "workspace is" in caplog.text

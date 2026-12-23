from __future__ import annotations

import json
from pathlib import Path

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common.message_utils import content_to_text
from agent.core.deep.middleware.open_model import has_changes_in_the_open_model
from agent.turn import context_client

RENDERED = Path(__file__).parents[5] / "apps/workspace/tests/fixtures/workspace/rendered.json"
BLOCK = json.loads(RENDERED.read_text(encoding="utf-8"))
OPEN_MODEL, CHANGES = BLOCK["openModelLine"], BLOCK["modelChangesHeader"]
TAKEN_BACK = f'{OPEN_MODEL}\n{CHANGES}\n- c1 · "10 walls" · applied, then TAKEN BACK by the person'
CLAIM = AIMessage(content="10 Wände erhalten im bestehenden Vorschlag den Aufbau AW 38.")
DONE = AIMessage(content="10 Wände erhalten den Aufbau AW 38.")


@tool(description="Run one operation.")
def call_operation(name: str, input: dict) -> str:
    return "Waits for the person."


def preview() -> AIMessage:
    given = {"name": "cad-change", "input": {"act": "preview"}}
    return AIMessage(content="", tool_calls=[{"name": "call_operation", "args": given, "id": "c1"}])


async def asked(script: list[AIMessage], workspace: str | None) -> tuple[ScriptedChatModel, str]:
    model = ScriptedChatModel(script=script)
    turn = await deep_harness(model, [call_operation]).turn("Gib allen Wänden AW 38.", workspace_block=workspace)
    return model, turn.result.text


async def test_an_answer_that_only_claims_a_proposal_is_sent_back_and_the_preview_is_made() -> None:
    model, text = await asked([CLAIM, preview(), DONE], TAKEN_BACK)
    assert "shows no card" in str(model.requests[1][-1].content)
    assert text == DONE.content


async def test_an_answer_that_needs_no_card_is_asked_about_once() -> None:
    model, text = await asked([DONE, DONE], TAKEN_BACK)
    assert len(model.requests) == 2
    assert text == DONE.content


async def test_an_answer_behind_a_preview_stands() -> None:
    model, _ = await asked([preview(), DONE], TAKEN_BACK)
    assert len(model.requests) == 2


@pytest.mark.parametrize("workspace", [None, OPEN_MODEL, CHANGES])
async def test_a_turn_without_an_open_model_or_earlier_changes_is_left_alone(workspace: str | None) -> None:
    model, _ = await asked([DONE], workspace)
    assert len(model.requests) == 1


def test_the_words_it_looks_for_are_the_ones_the_workspace_writes() -> None:
    assert has_changes_in_the_open_model(f"{OPEN_MODEL}\n{CHANGES}")


async def test_the_call_tool_carries_the_inputs_and_the_page_as_the_workspace_wrote_them() -> None:
    sent = {
        "projectContext": None,
        "projectMemory": None,
        "orgInstructions": None,
        "workspace": f"{OPEN_MODEL}\n{BLOCK['oneCallChangesIt']}",
        "openModelHelp": BLOCK["openModelHelp"],
    }
    received = context_client._parse_blocks({"data": sent})
    model = ScriptedChatModel(script=[preview(), DONE])
    harness = deep_harness(model, [call_operation])
    await harness.turn(
        "Gib allen Wänden AW 38.", workspace_block=received.workspace, open_model_help=received.open_model_help
    )
    for offered in model.tool_payloads:
        described = {tool["function"]["name"]: tool["function"]["description"] for tool in offered}
        assert BLOCK["openModelHelp"] in described["call_operation"]
    first = "".join(content_to_text(message.content) for message in model.requests[0])
    assert BLOCK["oneCallChangesIt"] in first and "description of call_operation" in BLOCK["oneCallChangesIt"]
    assert "cad-change, act preview." in BLOCK["openModelHelp"] and "Show, then speak." in BLOCK["openModelHelp"]


async def test_without_an_open_model_the_call_tool_says_only_what_it_always_says() -> None:
    model, _ = await asked([DONE], None)
    described = {tool["function"]["name"]: tool["function"]["description"] for tool in model.tool_payloads[0]}
    assert described["call_operation"] == "Run one operation."


def test_the_largest_block_the_workspace_writes_is_never_cut() -> None:
    assert BLOCK["largestWorkspaceChars"] <= context_client.WORKSPACE_MAX_CHARS


def test_a_cut_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    long = "x" * (context_client.WORKSPACE_MAX_CHARS + 1)
    data = {"projectContext": None, "projectMemory": None, "orgInstructions": None, "workspace": f"kept\n{long}"}
    assert context_client._parse_blocks({"data": data}).workspace == "kept"
    assert "workspace is" in caplog.text

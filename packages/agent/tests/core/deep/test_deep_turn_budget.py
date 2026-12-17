from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.passages import grounding_capture  # noqa: F401
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.turn_budget import TURN_BUDGET_OPEN
from agent.common.turn_budget import turn_budget_line
from agent.common.turn_budget import without_turn_budget
from agent.core.deep.middleware.guards import OUT_OF_SCOPE


@tool(description="Search documents.")
def knowledge_search(query: str) -> str:
    return f"Treffer zu: {query}"


@tool(description="Read one passage.")
def read_passage(passage: str) -> str:
    return f"Passage {passage}"


_ANSWER = AIMessage(content="Die Antwort [S1].")


def _rounds(*script: AIMessage) -> DeepRounds:
    return DeepRounds(ScriptedChatModel(script=list(script)), [knowledge_search, read_passage])


def test_the_line_states_both_budgets_and_what_happens_when_one_runs_out():
    line = turn_budget_line(calls_used=7, max_calls=120, input_spent=184_400, max_input=600_000)

    assert line == (
        "\n\n[turn budget: 7 of 120 tool calls used, 184k of 600k input tokens spent. "
        "When either runs out, tools stop running and the turn ends with your answer.]"
    )
    assert without_turn_budget("Treffer" + line) == "Treffer"


def test_a_switched_off_budget_is_not_stated():
    assert "input tokens" not in turn_budget_line(calls_used=1, max_calls=120, input_spent=10, max_input=0)
    assert turn_budget_line(calls_used=1, max_calls=0, input_spent=10, max_input=0) == ""


def test_only_a_trailing_budget_line_is_taken_off():
    text = "Treffer\n\n[turn budget: in the passage itself]\nmore text"

    assert without_turn_budget(text) == text


async def test_the_last_result_of_each_round_carries_the_remaining_budget():
    rounds = _rounds(
        batch(call("knowledge_search", "k1", query="Fluchtweg"), call("read_passage", "p1", passage="S1")),
        batch(call("knowledge_search", "k2", query="Stiege")),
        _ANSWER,
    )

    run = await rounds.turn()

    assert TURN_BUDGET_OPEN not in run.shown_for("k1"), "one line per round, not per call"
    assert run.shown_for("p1").startswith("Passage S1" + TURN_BUDGET_OPEN)
    assert "2 of 120 tool calls used" in run.shown_for("p1")
    assert "3 of 120 tool calls used" in run.shown_for("k2")


async def test_a_refused_last_call_leaves_the_line_on_the_last_call_that_ran():
    rounds = _rounds(
        batch(call("knowledge_search", "k", query="Fluchtweg"), call("read_passage", "p", passage="S1")), _ANSWER
    )

    run = await rounds.turn(extras={OUT_OF_SCOPE: {"read_passage": "Not in this turn."}})

    assert run.shown_for("p") == "Not in this turn."
    assert "2 of 120 tool calls used" in run.shown_for("k")


async def test_the_line_is_stored_so_the_next_request_extends_the_last():
    model = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="Fluchtweg")), _ANSWER])
    run = await DeepRounds(model, [knowledge_search]).turn()

    stored = next(m for m in run.messages if isinstance(m, ToolMessage))
    seen = [m for m in model.calls[1]["messages"] if isinstance(m, ToolMessage)]
    assert [m.content for m in seen] == [stored.content]
    assert TURN_BUDGET_OPEN in stored.content


@pytest.mark.usefixtures("grounding_capture")
def test_a_result_with_the_line_yields_the_same_sources():
    from knowledge_layer.search import format_results

    chunk = SimpleNamespace(
        file_name="Plan.pdf",
        page_number=3,
        content="Fluchtweg.",
        content_type=SimpleNamespace(value="text"),
        score=0.8,
        metadata={"collection": "proj_1", "shelf": "project"},
    )
    text = format_results(SimpleNamespace(success=True, error_message=None, chunks=[chunk]), "Fluchtweg")
    line = turn_budget_line(calls_used=1, max_calls=120, input_spent=40_000, max_input=600_000)

    with_line = extract_sources_from_tool_result("knowledge_search", text + line)

    assert with_line and with_line == extract_sources_from_tool_result("knowledge_search", text)
    assert all("turn budget" not in (entry.chunk_text or "") for entry in with_line)


def test_an_empty_search_with_the_line_is_still_no_source():
    line = turn_budget_line(calls_used=1, max_calls=120, input_spent=40_000, max_input=600_000)

    assert extract_sources_from_tool_result("project_files_search", "Search returned no results." + line) == []

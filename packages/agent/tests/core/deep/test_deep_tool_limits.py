from __future__ import annotations

from types import SimpleNamespace

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.common.tool_errors import FAILURE_IS_NOT_A_FACT

RAN: list[str] = []


@tool(description="Open a named passage of a known document.")
def read_passage(document: str) -> str:
    RAN.append(document)
    return f"Passage aus {document}"


@tool(description="Search the web.")
def broken_search(query: str) -> str:
    raise ConnectionError("upstream reset")


def _wide_round(n: int) -> AIMessage:
    calls = [{"name": "read_passage", "args": {"document": f"Dok {i}"}, "id": f"p{i}"} for i in range(n)]
    return AIMessage(content="", tool_calls=calls)


async def test_a_turn_past_its_tool_call_ceiling_still_ends_with_an_answer():
    RAN.clear()
    model = ScriptedChatModel(script=[_wide_round(5), AIMessage(content="Was ich lesen konnte, reicht.")])
    limits = SimpleNamespace(max_tool_calls_per_turn=2, max_input_tokens_per_turn=0)
    harness = deep_harness(model, [read_passage], research_config=limits)

    run = await harness.turn("Lies alle fünf.")

    assert sorted(RAN) == ["Dok 0", "Dok 1"]
    assert run.result.text == "Was ich lesen konnte, reicht."
    answered = [m.tool_call_id for m in model.requests[-1] if isinstance(m, ToolMessage)]
    assert sorted(answered) == [f"p{i}" for i in range(5)], "every call the model made is answered"


async def test_a_tool_that_raises_is_an_answered_call_not_a_dead_turn():
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "broken_search", "args": {"query": "OIB"}, "id": "s1"}]),
            AIMessage(content="Die Suche war gerade nicht erreichbar."),
        ]
    )

    run = await deep_harness(model, [broken_search]).turn("Such nach OIB.")

    (result,) = [m for m in model.requests[-1] if isinstance(m, ToolMessage)]
    assert result.status == "error" and FAILURE_IS_NOT_A_FACT in str(result.content)
    assert run.result.text == "Die Suche war gerade nicht erreichbar."

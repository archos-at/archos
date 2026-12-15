from __future__ import annotations

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common import turn_status
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.core.deep.middleware.guards import OUT_OF_SCOPE

RAN: list[str] = []


@tool(description="Search the web.")
def web_search_tool(query: str) -> str:
    RAN.append(f"web_search_tool:{query}")
    return f"Web-Treffer zu: {query}"


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    RAN.append(f"knowledge_search:{query}")
    return f"Treffer zu: {query}"


@tool(description="Emit a UI card.")
def emit_card(kind: str) -> str:
    RAN.append(f"emit_card:{kind}")
    return "Karte erstellt"


_TOOLS = [web_search_tool, knowledge_search, emit_card]

_ANSWER = AIMessage(content="Die Antwort [1].")


@pytest.fixture(autouse=True)
def _registry():
    reset_registry()
    populate_from_config(
        [
            {"id": "web_search", "name": "Web-Suche", "description": "Search the web.", "tools": ["web_search_tool"]},
            {
                "id": "knowledge_layer",
                "name": "Wissensbasis",
                "description": "Search documents.",
                "tools": ["knowledge_search"],
            },
        ]
    )
    RAN.clear()
    turn_status._retrieval_round.set(None)
    yield
    reset_registry()
    turn_status._retrieval_round.set(None)


def _rounds(*script: AIMessage) -> tuple[DeepRounds, ScriptedChatModel]:
    model = ScriptedChatModel(script=list(script))
    return DeepRounds(model, _TOOLS), model


class TestTheCallIsRefusedNotRemoved:
    async def test_a_call_to_a_switched_off_source_does_not_run_and_the_tool_stays_bound(self):
        rounds, model = _rounds(batch(call("web_search_tool", "w", query="OIB 2")), _ANSWER)

        run = await rounds.turn(disabled={"web_search"})

        assert RAN == []
        assert model.calls[0]["bound_tools"] == ["web_search_tool", "knowledge_search", "emit_card"]
        answer = run.answer_for("w")
        assert "Web-Suche" in answer
        assert "switched off" in answer
        assert "was not consulted" in answer
        assert "not switched off still run" in answer, "the refusal stops this source, not the research"
        assert "what you already have" not in answer

    async def test_the_rest_of_the_round_still_runs(self):
        rounds, _ = _rounds(
            batch(call("web_search_tool", "w", query="OIB 2"), call("knowledge_search", "k", query="OIB 2")), _ANSWER
        )

        run = await rounds.turn(disabled={"web_search"})

        assert RAN == ["knowledge_search:OIB 2"]
        assert run.answer_for("k") == "Treffer zu: OIB 2"
        assert "switched off" in run.answer_for("w")
        assert sorted(run.answered()) == sorted(run.asked())

    async def test_a_tool_belonging_to_no_source_is_never_refused(self):
        rounds, _ = _rounds(
            batch(call("emit_card", "c", kind="verdict_header"), call("knowledge_search", "k", query="OIB 2")), _ANSWER
        )

        run = await rounds.turn(disabled={"web_search", "knowledge_layer"})

        assert RAN == ["emit_card:verdict_header"]
        assert "switched off" in run.answer_for("k")

    async def test_a_tool_out_of_this_turns_scope_is_refused_with_its_own_sentence(self):
        rounds, _ = _rounds(batch(call("emit_card", "c", kind="verdict_header")), _ANSWER)

        run = await rounds.turn(extras={OUT_OF_SCOPE: {"emit_card": "Not in this turn: no card here."}})

        assert RAN == []
        assert run.answer_for("c") == "Not in this turn: no card here."


class TestTheRecord:
    async def test_a_refused_round_announces_no_retrieval(self, emitted):
        rounds, _ = _rounds(batch(call("web_search_tool", "w", query="OIB 2")), _ANSWER)

        run = await rounds.turn(disabled={"web_search"})

        assert run.values["rounds"] == 1
        assert [s.id for s in emitted.steps if s.id.startswith("status:retrieval")] == []

    async def test_the_refusal_is_its_own_technical_record(self, emitted):
        rounds, _ = _rounds(
            batch(call("web_search_tool", "w", query="OIB 2"), call("knowledge_search", "k", query="OIB 2")), _ANSWER
        )

        await rounds.turn(disabled={"web_search"})

        (record,) = [step for step in emitted.steps if step.id.startswith("status:refused")]
        assert record.id == "status:refused:0"
        assert (record.detail["round"], record.detail["withheld"]) == (0, 1)
        assert record.channel == turn_status.CHANNEL_TECHNICAL
        assert "key" not in record

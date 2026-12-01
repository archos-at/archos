from __future__ import annotations

from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.common import LLMProvider
from agent.common import turn_status
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import bind_steer_inbox
from agent.common.steering import unbind_steer_inbox
from agent.core.agent import ChatAgent
from agent.core.models import ResearchAgentState
from agent.core.turn_binding import TurnConfig

RAN: list[str] = []


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    RAN.append(f"knowledge_search:{query}")
    return f"Treffer zu: {query}"


@tool(description="Open a named passage of a known document.")
def read_passage(document: str) -> str:
    RAN.append(f"read_passage:{document}")
    return f"Passage aus {document}"


@tool(description="Search the web.")
def web_search_tool(query: str) -> str:
    RAN.append(f"web_search_tool:{query}")
    return f"Web-Treffer zu: {query}"


@tool(description="Propose a change to a file.")
def propose_file_change(path: str) -> str:
    RAN.append(f"propose_file_change:{path}")
    return "Vorschlag abgelegt"


_TOOLS = [knowledge_search, read_passage, web_search_tool, propose_file_change]


def _script() -> list[AIMessage]:
    return [
        batch(call("knowledge_search", "a", query="Fluchtweg"), call("read_passage", "b", document="OIB 2")),
        batch(
            call("knowledge_search", "a2", query="Fluchtweg"),
            call("read_passage", "c", document="OIB 4"),
            call("web_search_tool", "w", query="Fluchtweg"),
        ),
        AIMessage(content="Die Antwort [1]."),
    ]


@pytest.fixture(autouse=True)
def _world():
    reset_registry()
    populate_from_config(
        [{"id": "web_search", "name": "Web-Suche", "description": "Search the web.", "tools": ["web_search_tool"]}]
    )
    RAN.clear()
    turn_status._retrieval_round.set(None)
    with (
        patch.object(SourceRegistry, "all_sources", return_value=[SourceEntry(url="https://example.com")]),
        patch("agent.core.answer_pipeline.verify_citations") as verify,
        patch("agent.core.answer_pipeline.sanitize_report") as sanitize,
    ):
        verify.side_effect = lambda content, reg, reference_sources=None, **_: MagicMock(
            verified_report=content, removed_citations=[]
        )
        sanitize.side_effect = lambda content: MagicMock(sanitized_report=content)
        yield
    reset_registry()
    turn_status._retrieval_round.set(None)


async def _legacy(emitted) -> dict:
    llm = MagicMock()
    llm.bind_tools = MagicMock(return_value=llm)
    llm.bind = MagicMock(return_value=llm)
    llm.ainvoke = AsyncMock(side_effect=_script())
    provider = MagicMock(spec=LLMProvider)
    provider.get = MagicMock(return_value=llm)
    agent = ChatAgent(llm_provider=provider, tools=_TOOLS, system_prompt="Du bist der Agent.", max_tool_iterations=7)
    result = await agent.run(
        ResearchAgentState(messages=[HumanMessage(content="Wie lang darf der Fluchtweg sein?")]),
        turn=TurnConfig(disabled_sources=frozenset({"web_search"})),
    )
    return _outcome(result.messages, llm.ainvoke.await_count, result.tool_iterations, emitted)


async def _deep(emitted) -> dict:
    model = ScriptedChatModel(script=_script())
    run = await DeepRounds(model, _TOOLS).turn(disabled={"web_search"})
    return _outcome(run.messages, len(model.calls), run.values["rounds"], emitted)


def _outcome(messages, model_calls: int, rounds: int, emitted) -> dict:
    answers = {m.tool_call_id: str(m.content) for m in messages if isinstance(m, ToolMessage)}
    outcome = {
        "ran": sorted(RAN),
        "model_calls": model_calls,
        "rounds": rounds,
        "answers": answers,
        "records": sorted(s.id for s in emitted.steps),
    }
    RAN.clear()
    emitted.clear()
    return outcome


async def test_legacy_and_middleware_spend_the_same_and_run_the_same_calls(emitted):
    legacy = await _legacy(emitted)
    deep = await _deep(emitted)

    assert deep["ran"] == legacy["ran"] == ["knowledge_search:Fluchtweg", "read_passage:OIB 2", "read_passage:OIB 4"]
    assert deep["model_calls"] == legacy["model_calls"] == 3
    assert deep["rounds"] == legacy["rounds"] == 2
    assert deep["answers"] == legacy["answers"]
    technical = [r for r in legacy["records"] if r.split(":")[1] in {"repeat", "refused", "width", "retrieval"}]
    assert technical == ["status:refused:1", "status:repeat:1", "status:retrieval:0", "status:retrieval:1"]
    assert deep["records"] == [r for r in legacy["records"] if r != "status:citations"], (
        "citations is the settle step (S3)"
    )


async def test_a_write_chosen_before_a_steer_arrived_is_held(emitted):
    inbox = SteerInbox()
    model = ScriptedChatModel(
        script=[batch(call("propose_file_change", "p", path="/drafts/a.md")), AIMessage(content="Erledigt.")],
        on_call=lambda _messages: (
            inbox.offer(SteerNote(steer_id="s1", text="Doch lieber b.md")) if not inbox.received else None
        ),
    )
    token = bind_steer_inbox(inbox)
    try:
        run = await DeepRounds(model, _TOOLS).turn()
    finally:
        unbind_steer_inbox(token)

    assert RAN == []
    assert run.answer_for("p") == HELD_FOR_STEER
    (record,) = [s for s in emitted.steps if s.id.startswith("status:steered")]
    assert (record.detail["round"], record.detail["withheld"]) == (0, 1)


def test_the_guard_plans_the_round_before_the_budget_charges_it():
    from agent.core.deep.middleware.guards import ToolGuardMiddleware
    from agent.core.deep.middleware.rounds import RoundBudgetMiddleware
    from agent.core.deep.stack import BuildContext
    from agent.core.deep.stack import our_middleware

    kinds = [type(m) for m in our_middleware(BuildContext(config=None, builder=None, tools=(), backend=None))]

    assert kinds.index(RoundBudgetMiddleware) < kinds.index(ToolGuardMiddleware), (
        "after_model runs inner first: the guard's plan must exist when the budget charges the round"
    )

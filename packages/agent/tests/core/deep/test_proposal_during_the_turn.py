from __future__ import annotations

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.cards.registry import CardRegistry
from agent.cards.registry import get_card_registry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common.wire_v2 import CardBody
from agent.common.wire_v2 import TextMessageStartBody
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.resume import Reply
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import reset_reply
from agent.turn.answer_stream import bound_live_prose

PROPOSAL = {"type": "operation_proposal", "title": "Wände versetzen", "proposal_id": "p-1"}


@tool(description="Prepare a change.")
def prepare(what: str) -> str:
    get_card_registry().add(dict(PROPOSAL))
    return "Waits for the person."


@tool(description="Search.")
def web_search(query: str) -> str:
    return f"results: {query}"


def _calls(name: str, call_id: str, **args) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": call_id}])


@pytest.fixture(autouse=True)
def _a_turn_with_live_prose_and_cards():
    token = set_card_registry(CardRegistry())
    with bound_live_prose("msg-parity"):
        yield
    reset_card_registry(token)


def _assert_card_before_the_work_that_follows(bodies: list) -> None:
    (card,) = [at for at, body in enumerate(bodies) if isinstance(body, CardBody)]
    later = [at for at, body in enumerate(bodies) if "results-later" in str(body)]
    text = next(at for at, body in enumerate(bodies) if isinstance(body, TextMessageStartBody))
    assert later and card < later[0] < text


async def test_a_prepared_change_shows_its_card_before_the_agent_works_on():
    script = [
        _calls("prepare", "c1", what="walls"),
        _calls("web_search", "c2", query="results-later"),
        AIMessage(content="Die Karte versetzt die Wände."),
    ]
    run = await deep_harness(ScriptedChatModel(script=script), [prepare, web_search]).turn("Versetze die Wände.")

    _assert_card_before_the_work_that_follows(run.bodies)


async def test_so_it_does_after_an_answered_question():
    script = [
        _calls(ASK_USER, "a1", question="Welche?", options=["Nord", "Süd"]),
        _calls("prepare", "c1", what="walls"),
        _calls("web_search", "c2", query="results-later"),
        AIMessage(content="Die Karte versetzt die Wände."),
    ]
    chat = deep_harness(ScriptedChatModel(script=script), [prepare, web_search, deep_ask_user_tool])
    asked = await chat.turn("Versetze die Wände.", thread_id="conv-reply")
    token = bind_reply(Reply(asked.state.pending_interaction["interaction_id"], "Nord"))
    try:
        answered = await chat.turn("Nord", thread_id="conv-reply")
    finally:
        reset_reply(token)

    _assert_card_before_the_work_that_follows(answered.bodies)

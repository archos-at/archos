from __future__ import annotations

import asyncio

import pytest
from agent_testing.deep_prompt import rendered_note
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common import turn_clock
from agent.core.deep.middleware.guards import CHANGE_OUT_OF_TIME
from agent.core.deep.middleware.guards import NO_TIME_LEFT
from agent.core.deep.middleware.guards import OUT_OF_TIME
from agent.core.deep.middleware.guards import SCRIPT_OUT_OF_TIME
from agent.core.deep.middleware.rounds import TIME_ANCHOR
from agent.core.models.conversation import ConversationState

_ANSWER = AIMessage(content="Die Antwort, so weit sie reicht.")


@pytest.fixture
def now(monkeypatch):
    at = [0.0]
    monkeypatch.setattr(turn_clock, "_now", lambda: at[0])
    return at


def _search_that_takes(now: list[float], seconds: float):
    @tool(description="Search documents.")
    def knowledge_search(query: str) -> str:
        now[0] += seconds
        return f"Treffer zu: {query}"

    return knowledge_search


async def test_a_turn_near_its_time_limit_answers_from_what_it_has(now):
    model = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="Fluchtweg")), _ANSWER])

    with turn_clock.running(1000):
        run = await DeepRounds(model, [_search_that_takes(now, 850)]).turn()

    assert model.calls[-1]["messages"][-1].content == TIME_ANCHOR
    assert model.calls[-1]["tool_choice"] == "none"
    assert run.values["research_truncated"] is True
    assert run.messages[-1].content == _ANSWER.content


async def test_a_turn_with_time_left_is_not_cut_short(now):
    model = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="Fluchtweg")), _ANSWER])

    with turn_clock.running(1000):
        run = await DeepRounds(model, [_search_that_takes(now, 100)]).turn()

    assert model.calls[-1]["messages"][-1].content != TIME_ANCHOR
    assert not run.values["research_truncated"]


async def test_no_tool_starts_once_the_time_for_tools_is_over(now):
    ran = []

    @tool(description="Search documents.")
    def knowledge_search(query: str) -> str:
        ran.append(query)
        return "Treffer"

    class SlowToReply(ScriptedChatModel):
        def _generate(self, messages, stop=None, run_manager=None, **kwargs):
            now[0] += 950
            return super()._generate(messages, stop, run_manager, **kwargs)

    model = SlowToReply(script=[batch(call("knowledge_search", "k", query="Fluchtweg")), _ANSWER])
    with turn_clock.running(1000):
        run = await DeepRounds(model, [knowledge_search]).turn()

    assert ran == []
    assert run.answer_for("k") == NO_TIME_LEFT


async def test_a_tool_that_outlasts_the_turn_is_stopped_and_the_answer_still_comes():
    @tool(description="Search documents.")
    async def knowledge_search(query: str) -> str:
        await asyncio.sleep(30)
        return "Treffer"

    model = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="Fluchtweg")), _ANSWER])

    with turn_clock.running(0.5):
        run = await DeepRounds(model, [knowledge_search]).turn()

    assert run.answer_for("k") == OUT_OF_TIME
    assert run.messages[-1].content == _ANSWER.content


def _door_call(operation: str, seconds: float, done: list[str], now: list[float] | None = None, asked_at: float = 0):
    @tool(description="Run an operation.")
    async def call_operation(name: str) -> str:
        await asyncio.sleep(seconds)
        done.append(name)
        return "Vorschlag angelegt"

    class AsksAt(ScriptedChatModel):
        def _generate(self, messages, stop=None, run_manager=None, **kwargs):
            if now is not None:
                now[0] = max(now[0], asked_at)
            return super()._generate(messages, stop, run_manager, **kwargs)

    asked = {"name": "call_operation", "args": {"name": operation}, "id": "c"}
    model = AsksAt(script=[AIMessage(content="", tool_calls=[asked]), _ANSWER])
    return DeepRounds(model, [call_operation])


@pytest.mark.parametrize(("operation", "finishes"), [("something-that-writes", True), ("knowledge-search", False)])
async def test_only_a_change_under_way_outlasts_the_time_for_looking_things_up(now, operation, finishes):
    done: list[str] = []
    turn = _door_call(operation, 0.5, done, now, asked_at=899.9)

    with turn_clock.running(1000):
        run = await turn.turn()

    assert done == ([operation] if finishes else [])
    assert run.answer_for("c") == ("Vorschlag angelegt" if finishes else OUT_OF_TIME)


async def test_a_change_the_turn_cannot_wait_for_may_be_waiting_for_the_person():
    turn = _door_call("something-that-writes", 30, [])

    with turn_clock.running(0.5):
        run = await turn.turn()

    assert run.answer_for("c") == CHANGE_OUT_OF_TIME
    assert run.messages[-1].content == _ANSWER.content


def _script_that_takes(seconds: float, asks_at: tuple[list[float], float] | None = None):
    @tool(description="Run a script.")
    async def execute(code: str) -> str:
        await asyncio.sleep(seconds)
        return "Zehn Punkte angelegt"

    class AsksAt(ScriptedChatModel):
        def _generate(self, messages, stop=None, run_manager=None, **kwargs):
            if asks_at is not None:
                now, at = asks_at
                now[0] = max(now[0], at)
            return super()._generate(messages, stop, run_manager, **kwargs)

    model = AsksAt(script=[batch(call("execute", "x", code="await tools.call_operation({})")), _ANSWER])
    return DeepRounds(model, [execute])


async def test_a_script_under_way_gets_the_time_a_change_gets(now):
    with turn_clock.running(1000):
        run = await _script_that_takes(0.5, (now, 899.9)).turn()

    assert run.answer_for("x") == "Zehn Punkte angelegt"


async def test_a_stopped_script_says_that_what_it_changed_stands():
    with turn_clock.running(0.5):
        run = await _script_that_takes(30).turn()

    assert run.answer_for("x") == SCRIPT_OUT_OF_TIME
    assert run.messages[-1].content == _ANSWER.content


async def test_a_model_call_that_would_run_past_the_turn_makes_way_for_the_answer():
    class Hanging(ScriptedChatModel):
        hung: bool = False

        async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
            if not self.hung:
                self.hung = True
                await asyncio.sleep(30)
            return await super()._agenerate(messages, stop, run_manager, **kwargs)

    model = Hanging(script=[_ANSWER])

    with turn_clock.running(0.5):
        async with asyncio.timeout(5):
            run = await DeepRounds(model, []).turn()

    assert model.calls[-1]["messages"][-1].content == TIME_ANCHOR
    assert run.values["research_truncated"] is True
    assert run.messages[-1].content == _ANSWER.content


def test_the_time_is_stated_once_where_the_turn_is_planned():
    state = ConversationState(messages=[])

    with turn_clock.running(2700):
        note = rendered_note(state)

    assert "this turn has 45 minutes. After 36 of them" in note
    assert "still being looked up at minute 40 is stopped" in note
    assert "Time:" not in rendered_note(state)

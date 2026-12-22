from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.common.wire_v2 import StepFinishedBody
from agent.core.deep.middleware.todos import MAX_TODO_CHARS
from agent.core.deep.middleware.todos import MAX_TODOS
from agent.core.deep.middleware.todos import forgotten_todos
from agent.core.deep.middleware.todos import todos_step

OPEN = [{"content": "Fluchtwege prüfen", "status": "in_progress"}, {"content": "Bericht", "status": "pending"}]
DONE = [{**todo, "status": "completed"} for todo in OPEN]


def _writes(todos: list[dict], call_id: str) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": "write_todos", "args": {"todos": todos}, "id": call_id}])


def _lists(bodies: list) -> list[list[tuple[str, str]]]:
    steps = [body.step for body in bodies if isinstance(body, StepFinishedBody) and body.step.kind == "todos"]
    assert {step.id for step in steps} <= {"todos"}
    return [[(todo.text, todo.status) for todo in step.todos] for step in steps]


async def test_each_change_of_the_list_reaches_the_person_and_the_answer_follows() -> None:
    model = ScriptedChatModel(script=[_writes(OPEN, "t1"), _writes(DONE, "t2"), AIMessage(content="Fertig.")])
    turn = await deep_harness(model).turn("Prüfe die Fluchtwege und schreib den Bericht.")

    assert _lists(turn.bodies) == [
        [("Fluchtwege prüfen", "in_progress"), ("Bericht", "pending")],
        [("Fluchtwege prüfen", "completed"), ("Bericht", "completed")],
    ]
    assert turn.result.text == "Fertig."


async def test_two_lists_in_one_round_are_refused_and_neither_is_shown() -> None:
    twice = AIMessage(content="", tool_calls=[*_writes(OPEN, "t1").tool_calls, *_writes(DONE, "t2").tool_calls])
    model = ScriptedChatModel(script=[twice, AIMessage(content="Fertig.")])
    turn = await deep_harness(model).turn("Prüfe die Fluchtwege und schreib den Bericht.")

    assert _lists(turn.bodies) == []
    assert turn.result.text == "Fertig."


async def test_the_system_prompt_stays_ours_and_the_tool_is_offered() -> None:
    model = ScriptedChatModel(script=[AIMessage(content="Höchstens 40 m.")])
    await deep_harness(model).turn("Fluchtweg in GK 4?")

    assert "write_todos" not in str(model.requests[0][0].content)
    assert "write_todos" in [payload["function"]["name"] for payload in model.tool_payloads[0]]


def test_an_open_list_the_model_no_longer_sees_is_told_again() -> None:
    question = HumanMessage(content="Weiter")
    seen = ToolMessage(content="Updated", name="write_todos", tool_call_id="t1")

    assert "- pending: Bericht" in (forgotten_todos(OPEN, [question]) or "")
    assert forgotten_todos(OPEN, [seen, question]) is None
    assert forgotten_todos(DONE, [question]) is None
    assert forgotten_todos([], [question]) is None


def test_a_list_longer_than_the_wire_allows_is_cut_and_never_fails_the_turn() -> None:
    step = todos_step([{"content": "x" * 500, "status": "pending"}] * 50 + [{"content": " ", "status": "pending"}])

    assert len(step.todos) == MAX_TODOS
    assert len(step.todos[0].text) <= MAX_TODO_CHARS

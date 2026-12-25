from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from dataclasses import field
from typing import Any

import pytest
from deepagents import create_deep_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Interrupt
from langgraph.types import interrupt

from agent.core.deep.middleware.resume import FollowUpAfterUnansweredMiddleware
from agent.core.deep.resume import NOT_ANSWERED
from agent.core.deep.resume import Reply
from agent.core.deep.resume import awaiting_input
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import reset_reply
from agent.core.deep.resume import resume_value
from agent.core.deep.resume import turn_input


class _Scripted(GenericFakeChatModel):
    def bind_tools(self, tools: Any, **kwargs: Any) -> _Scripted:
        return self


@dataclass(frozen=True)
class _Context:
    extras: dict[str, Any] = field(default_factory=dict)


CONFIG = {"configurable": {"thread_id": "conversation-1:deep"}}


def _script() -> Iterator[AIMessage]:
    yield AIMessage(
        content="",
        tool_calls=[
            {"name": "propose_file_change", "args": {"path": "/drafts/a.md"}, "id": "write-1"},
            {
                "name": "ask_user",
                "args": {"question": "Welches Modell?", "options": ["Castle.ifc", "Institute.ifc"]},
                "id": "ask-1",
            },
        ],
    )
    yield AIMessage(content="Fertig.")


def _graph(filed: list[str]) -> Any:
    @tool(description="File a proposal.")
    def propose_file_change(path: str) -> str:
        filed.append(path)
        return f"proposal {len(filed)} filed"

    @tool(description="Ask the person.")
    def ask_user(question: str, options: list[str]) -> str:
        return str(interrupt({"question": question, "options": options}))

    return create_deep_agent(
        model=_Scripted(messages=_script()),
        tools=[propose_file_change, ask_user],
        middleware=[FollowUpAfterUnansweredMiddleware()],
        context_schema=_Context,
        checkpointer=InMemorySaver(),
    )


async def _run_turn(graph: Any, text: str, reply: Reply | None = None) -> dict[str, Any]:
    token = bind_reply(reply)
    try:
        start = await turn_input(graph, CONFIG, [HumanMessage(content=text)])
    finally:
        reset_reply(token)
    return await graph.ainvoke(start.graph_input, CONFIG, context=_Context(extras=start.extras))


@pytest.fixture
async def interrupted() -> tuple[Any, list[str]]:
    filed: list[str] = []
    graph = _graph(filed)
    await _run_turn(graph, "Prüf das Modell")
    return graph, filed


async def test_a_question_left_open_is_the_thread_s_state(interrupted) -> None:
    graph, filed = interrupted

    question = await awaiting_input(graph, CONFIG)

    assert question is not None
    assert (question["text"], question["input"], question["expires_at"]) == ("Welches Modell?", "choice", 0)
    assert [option["label"] for option in question["options"]] == ["Castle.ifc", "Institute.ifc"]
    assert filed == ["/drafts/a.md"]


async def test_a_button_reply_continues_the_interrupted_graph_and_files_nothing_twice(interrupted) -> None:
    graph, filed = interrupted
    question = await awaiting_input(graph, CONFIG)

    final = await _run_turn(graph, "2", Reply(interaction_id=question["interaction_id"], text="2"))

    answers = {m.tool_call_id: m.content for m in final["messages"] if isinstance(m, ToolMessage)}
    assert answers == {"write-1": "proposal 1 filed", "ask-1": "Institute.ifc"}
    assert filed == ["/drafts/a.md"]
    assert final["messages"][-1].content == "Fertig."
    assert [m.content for m in final["messages"] if isinstance(m, HumanMessage)] == ["Prüf das Modell"]
    assert await awaiting_input(graph, CONFIG) is None


async def test_a_typed_message_closes_the_question_unanswered_and_follows_it(interrupted) -> None:
    graph, filed = interrupted

    final = await _run_turn(graph, "Andere Frage: wie hoch ist die Traufe?")

    tail = final["messages"][-4:]
    assert [type(m).__name__ for m in tail] == ["ToolMessage", "ToolMessage", "HumanMessage", "AIMessage"]
    assert tail[1].content == NOT_ANSWERED
    assert tail[2].content == "Andere Frage: wie hoch ist die Traufe?"
    assert filed == ["/drafts/a.md"]
    assert await awaiting_input(graph, CONFIG) is None


async def test_a_reply_to_a_question_no_longer_open_is_read_as_a_typed_message(interrupted) -> None:
    graph, _ = interrupted

    start = await _resolve(graph, "Castle.ifc", Reply(interaction_id="gone", text="Castle.ifc"))

    assert start.graph_input.resume == {(await graph.aget_state(CONFIG)).interrupts[0].id: NOT_ANSWERED}


async def test_with_nothing_open_the_message_is_a_new_question() -> None:
    graph = _graph([])

    start = await _resolve(graph, "Hallo", None)

    assert [m.content for m in start.graph_input["messages"]] == ["Hallo"]
    assert start.extras == {}


async def _resolve(graph: Any, text: str, reply: Reply | None) -> Any:
    token = bind_reply(reply)
    try:
        return await turn_input(graph, CONFIG, [HumanMessage(content=text)])
    finally:
        reset_reply(token)


@pytest.mark.parametrize(("clicked", "label"), [("1", "2"), ("2", "3"), ("3", "4")])
def test_a_click_on_a_number_answers_that_number_and_not_the_place_it_stands_in(clicked: str, label: str) -> None:
    asked = Interrupt(value={"question": "Wie viele Geschosse?", "options": ["2", "3", "4"]})

    assert resume_value(asked, Reply("ask-1", clicked)) == label


@pytest.mark.parametrize(("typed", "answer"), [("2", "2"), ("4", "4"), ("1", "1"), (" sechs ", "sechs")])
def test_a_typed_number_is_the_answer_and_never_the_place_of_an_option(typed: str, answer: str) -> None:
    asked = Interrupt(value={"question": "Wie viele Geschosse?", "options": ["2", "3", "4"]})

    assert resume_value(asked, Reply("ask-1", typed, typed=True)) == answer

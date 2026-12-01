from __future__ import annotations

import pytest
from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.agents.deep_researcher.models import DeepResearchAgentState
from agent.common import turn_status
from agent.common.message_utils import is_steer
from agent.common.steering import HELD_FOR_STEER
from agent.common.steering import MAX_STEERS_PER_TURN
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import bind_steer_inbox
from agent.common.steering import unbind_steer_inbox
from agent.common.wire_v2 import FocusRegion
from agent.common.wire_v2 import SteerAppliedBody
from agent.core.answer_pipeline import this_turn
from agent.core.deep.handoff import DEEP_RESEARCH
from agent.core.deep.handoff import PLAN_APPROVE as APPROVE
from agent.core.deep.handoff import deep_research_tool
from agent.turn.commission import CommissionedRun

QUESTION = "Markier die Tür im Erdgeschoss."
NOTE = "nicht die Tür, die Treppe"

RAN: list[str] = []


@tool("look", description="Look at a page of the document.")
def look(page: int) -> str:
    RAN.append(f"look:{page}")
    return f"Seite {page}: Tür links, Treppe rechts"


@tool("canvas__mark", description="Propose an Anmerkung on the document.")
def mark(target: str) -> str:
    RAN.append(f"mark:{target}")
    return f"Vorgeschlagen: {target}"


@pytest.fixture(autouse=True)
def _clean_slate():
    RAN.clear()
    turn_status._retrieval_round.set(None)
    yield
    RAN.clear()


@pytest.fixture
def inbox():
    box = SteerInbox()
    token = bind_steer_inbox(box)
    yield box
    unbind_steer_inbox(token)


def _note(steer_id: str = "s1", region: FocusRegion | None = None, text: str = NOTE) -> SteerNote:
    return SteerNote(steer_id=steer_id, text=text, author="Anna Asker", focus_region=region)


def _steers(messages: list) -> list[int]:
    return [index for index, message in enumerate(messages) if is_steer(message)]


class TestTheNextRoundReadsTheNote:
    async def test_a_note_typed_during_round_one_is_read_in_round_two_and_holds_the_door_mark(self, inbox, emitted):
        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1), call("canvas__mark", "m1", target="Tür")]),
            AIMessage(content="", tool_calls=[call("canvas__mark", "m2", target="Treppe")]),
            AIMessage(content="Die Treppe ist markiert."),
            during={1: lambda: inbox.offer(_note())},
        )

        values = await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert RAN == ["look:1", "mark:Treppe"]
        held = [m for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == "m1"]
        assert [m.content for m in held] == [HELD_FOR_STEER]

        first, second, third = model.requests
        assert _steers(first) == []
        assert _steers(second) == [len(second) - 1], "the steer comes after the batch's tool results"
        assert isinstance(second[-2], ToolMessage)
        assert third[: len(second)] == second, "request k+1 starts with request k"
        assert second[-1].content == NOTE
        assert second[-1].additional_kwargs["steer"] == {"steer_id": "s1", "round": 2, "author": "Anna Asker"}

        stored = [m for m in values["messages"] if is_steer(m)]
        assert [m.content for m in stored] == [NOTE], "the steer is in the checkpoint"
        assert this_turn(values["messages"])[0].tool_calls[0]["id"] == "l1", "the turn still starts at the question"

        applied = [body.value for body in emitted if isinstance(body, SteerAppliedBody)]
        assert [(value.steer_id, value.round) for value in applied] == [("s1", 2)]
        record = emitted.step("status:steered:0")
        assert record.detail == {"round": 0, "withheld": 1}
        assert record.channel == turn_status.CHANNEL_TECHNICAL
        assert inbox.applied and not inbox.has_pending()

    async def test_a_note_that_arrives_while_tools_run_is_read_next_and_holds_nothing_already_run(self, inbox):
        @tool("look", description="Look at a page of the document.")
        def slow_look(page: int) -> str:
            RAN.append(f"look:{page}")
            inbox.offer(_note())
            return "Seite 1"

        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1)]), AIMessage(content="Die Treppe.")
        )

        await run_turn(outer_agent(model, [slow_look, mark]), QUESTION)

        assert RAN == ["look:1"]
        assert _steers(model.requests[1]) == [len(model.requests[1]) - 1]

    async def test_two_notes_keep_the_order_they_were_typed_in(self, inbox):
        def both():
            inbox.offer(_note("s1"))
            inbox.offer(SteerNote(steer_id="s2", text="und das Podest"))

        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1)]),
            AIMessage(content="Fertig."),
            during={1: both},
        )

        await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert [m.content for m in model.requests[1][-2:]] == [NOTE, "und das Podest"]

    async def test_a_box_drawn_while_the_agent_works_travels_with_the_note(self, inbox):
        region = FocusRegion(page=3, x=0.41, y=0.22, w=0.17, h=0.18)
        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=3)]),
            AIMessage(content="Fertig."),
            during={1: lambda: inbox.offer(_note(region=region))},
        )

        await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert "[Region: p. 3, x 0.41–0.58, y 0.22–0.40]" in model.requests[1][-1].content

    async def test_a_duplicate_is_read_once_and_the_limit_holds(self, inbox):
        def flood():
            for index in range(MAX_STEERS_PER_TURN + 2):
                inbox.offer(_note(f"s{index}", text=f"Notiz {index}"))
            inbox.offer(_note("s0", text="Notiz 0"))

        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1)]),
            AIMessage(content="Fertig."),
            during={1: flood},
        )

        values = await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert [m.content for m in values["messages"] if is_steer(m)] == [
            f"Notiz {index}" for index in range(MAX_STEERS_PER_TURN)
        ]


class TestTheFinalCall:
    async def test_a_note_typed_during_the_final_call_is_read_and_the_answer_written_again(self, inbox):
        model = scripted(
            AIMessage(content="Die Tür ist markiert."),
            AIMessage(content="", tool_calls=[call("canvas__mark", "m1", target="Treppe")]),
            AIMessage(content="Die Treppe ist markiert."),
            during={1: lambda: inbox.offer(_note())},
        )

        values = await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert len(model.requests) == 3
        assert model.requests[1][-1].content == NOTE
        assert RAN == ["mark:Treppe"]
        assert values["messages"][-1].content == "Die Treppe ist markiert."
        assert not inbox.has_pending()

    async def test_a_note_typed_while_a_run_is_commissioned_is_left_for_the_next_question(self, inbox, emitted):
        async def commission(question: str, *, data_sources=None) -> CommissionedRun:
            inbox.offer(_note())
            return CommissionedRun(run_id="run-1", run_message_id=None, conversation_id="c1")

        async def inline(_state: DeepResearchAgentState) -> DeepResearchAgentState:
            raise AssertionError("never in process")

        model = scripted(AIMessage(content="", tool_calls=[call(DEEP_RESEARCH, "r1", brief="Holzbau", plan=["x"])]))

        values = await run_turn(
            outer_agent(model, [deep_research_tool(inline, commission=commission)]), QUESTION, person=Person(APPROVE)
        )

        assert values["run_id"] == "run-1"
        assert not [m for m in values["messages"] if is_steer(m)]
        assert inbox.has_pending() and inbox.applied == []


class TestAcrossTurns:
    async def test_the_next_turn_sees_the_steer_and_starts_at_its_own_question(self, inbox):
        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1)]),
            AIMessage(content="Die Treppe."),
            AIMessage(content="Das Podest."),
            during={1: lambda: inbox.offer(_note())},
        )
        agent = outer_agent(model, [look, mark])

        await run_turn(agent, QUESTION)
        values = await run_turn(agent, "Und das Podest?")

        assert any(is_steer(m) and m.content == NOTE for m in model.requests[2])
        assert this_turn(values["messages"]) == [values["messages"][-1]]


class TestWithoutAnInbox:
    async def test_a_turn_outside_a_socket_runs_every_call(self):
        model = scripted(
            AIMessage(content="", tool_calls=[call("look", "l1", page=1), call("canvas__mark", "m1", target="Tür")]),
            AIMessage(content="Fertig."),
        )

        values = await run_turn(outer_agent(model, [look, mark]), QUESTION)

        assert sorted(RAN) == ["look:1", "mark:Tür"]
        assert not [m for m in values["messages"] if is_steer(m)]
        assert [m.content for m in values["messages"] if isinstance(m, HumanMessage)] == [QUESTION]

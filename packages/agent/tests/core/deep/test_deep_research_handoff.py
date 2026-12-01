from __future__ import annotations

import pytest
from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.agents.deep_researcher.models import DeepResearchAgentState
from agent.core.conversation import CONFINED_DEEP_RESEARCH_NOTE
from agent.core.conversation import DEEP_RESEARCH_UNAVAILABLE_NOTE
from agent.core.deep.handoff import DECLINED_NOTE
from agent.core.deep.handoff import DEEP_RESEARCH
from agent.core.deep.handoff import HEADLESS_NOTE
from agent.core.deep.handoff import PLAN_APPROVE as APPROVE
from agent.core.deep.handoff import PLAN_DECLINE as DECLINE
from agent.core.deep.handoff import RUN_STARTED_NOTE
from agent.core.deep.handoff import deep_research_tool
from agent.turn.commission import CommissionedRun
from agent.turn.commission import CommissionRefused

QUESTION = "Erstell mir einen Bericht zum Brandschutz im Holzbau."
BRIEF = "Brandschutz im mehrgeschossigen Holzbau in Wien"
DIRECT = "Direkt beantwortet [1]."


class Commission:
    def __init__(self, refusal: Exception | None = None) -> None:
        self.refusal = refusal
        self.briefs: list[str] = []

    async def __call__(self, question: str, *, data_sources: list[str] | None = None) -> CommissionedRun:
        self.briefs.append(question)
        if self.refusal is not None:
            raise self.refusal
        return CommissionedRun(run_id="run-1", run_message_id="msg-1", conversation_id="c1")


class Inline:
    def __init__(self) -> None:
        self.briefs: list[str] = []

    async def __call__(self, state: DeepResearchAgentState) -> DeepResearchAgentState:
        self.briefs.append(str(state.messages[-1].content))
        return DeepResearchAgentState(messages=[*state.messages, AIMessage(content="Deep report [1].")])


def _escalating(*after: AIMessage) -> list[AIMessage]:
    research = call(DEEP_RESEARCH, "r1", brief=BRIEF, plan=["OIB-Richtlinie 2 lesen", "Wiener Bauordnung prüfen"])
    return [AIMessage(content="", tool_calls=[research]), *after]


def _tool_result(values: dict) -> ToolMessage:
    return next(m for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == "r1")


@pytest.fixture
def emitted_quietly(emitted):
    return emitted


class TestApprovedPlanHandsOff:
    async def test_an_approved_plan_commissions_one_run_and_ends_the_turn(self, emitted_quietly):
        commission, inline = Commission(), Inline()
        model = scripted(*_escalating(AIMessage(content="never written")))
        person = Person(APPROVE)

        values = await run_turn(
            outer_agent(model, [deep_research_tool(inline, commission=commission)]), QUESTION, person=person
        )

        assert commission.briefs == [BRIEF]
        assert inline.briefs == []
        assert values["run_id"] == "run-1" and values["run_message_id"] == "msg-1"
        assert values["routing_decision"] == "deep"
        assert values["escalation_reason"] == BRIEF
        assert len(model.requests) == 1, "the turn ends once the run is commissioned"
        assert _tool_result(values).content == RUN_STARTED_NOTE
        assert BRIEF in person.prompts[0].text and "- OIB-Richtlinie 2 lesen" in person.prompts[0].text
        assert [option.label for option in person.prompts[0].options] == [APPROVE, DECLINE]

    async def test_a_changed_plan_commissions_the_persons_brief(self, emitted_quietly):
        commission = Commission()
        model = scripted(*_escalating())

        await run_turn(
            outer_agent(model, [deep_research_tool(Inline(), commission=commission)]),
            QUESTION,
            person=Person("Nur Brandabschnitte, nur Wien"),
        )

        assert commission.briefs == ["Nur Brandabschnitte, nur Wien"]

    async def test_the_next_turn_starts_without_the_previous_run(self, emitted_quietly):
        model = scripted(*_escalating(), AIMessage(content=DIRECT))
        agent = outer_agent(model, [deep_research_tool(Inline(), commission=Commission())])

        await run_turn(agent, QUESTION, person=Person(APPROVE))
        values = await run_turn(agent, "Und die Fluchtwege?")

        assert values["run_id"] is None and values["routing_decision"] is None
        assert values["messages"][-1].content == DIRECT


class TestADeclinedPlanAnswersDirectly:
    async def test_decline_runs_nothing_and_the_model_answers(self, emitted_quietly):
        commission, inline = Commission(), Inline()
        model = scripted(*_escalating(AIMessage(content=DIRECT)))

        values = await run_turn(
            outer_agent(model, [deep_research_tool(inline, commission=commission)]), QUESTION, person=Person(DECLINE)
        )

        assert commission.briefs == [] and inline.briefs == []
        assert values["deep_research_declined"] is True
        assert values.get("run_id") is None and values.get("routing_decision") != "deep"
        assert _tool_result(values).content == DECLINED_NOTE
        assert values["messages"][-1].content == DIRECT

    async def test_the_decline_holds_for_the_conversation_without_a_second_plan(self, emitted_quietly):
        commission = Commission()
        research_again = call(DEEP_RESEARCH, "r2", brief=BRIEF, plan=["x"])
        model = scripted(
            *_escalating(AIMessage(content=DIRECT)),
            AIMessage(content="", tool_calls=[research_again]),
            AIMessage(content=DIRECT),
        )
        agent = outer_agent(model, [deep_research_tool(Inline(), commission=commission)])
        person = Person(DECLINE)

        await run_turn(agent, QUESTION, person=person)
        values = await run_turn(agent, "Und die Fristen?", person=person)

        assert len(person.prompts) == 1, "no second plan after a decline"
        assert commission.briefs == []
        second = next(m for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == "r2")
        assert second.content == DECLINED_NOTE

    async def test_another_conversation_still_reaches_deep_research(self, emitted_quietly):
        commission = Commission()
        model = scripted(*_escalating(AIMessage(content=DIRECT)), *_escalating())
        agent = outer_agent(model, [deep_research_tool(Inline(), commission=commission)])

        await run_turn(agent, QUESTION, person=Person(DECLINE), thread_id="a")
        values = await run_turn(agent, QUESTION, person=Person(APPROVE), thread_id="b")

        assert values["run_id"] == "run-1"


class TestTheGate:
    @pytest.mark.parametrize(
        ("turn", "note"),
        [
            ({"deep_research_allowed": False}, DEEP_RESEARCH_UNAVAILABLE_NOTE),
            ({"confined": True}, CONFINED_DEEP_RESEARCH_NOTE),
            ({"deep_research_declined": True}, DECLINED_NOTE),
        ],
    )
    async def test_a_refused_turn_asks_nobody_runs_nothing_and_answers(self, emitted_quietly, turn, note):
        commission, inline = Commission(), Inline()
        model = scripted(*_escalating(AIMessage(content=DIRECT)))
        person = Person()

        values = await run_turn(
            outer_agent(model, [deep_research_tool(inline, commission=commission)]), QUESTION, person=person, **turn
        )

        assert person.prompts == [], "no plan is offered for a run that cannot start"
        assert commission.briefs == [] and inline.briefs == []
        assert _tool_result(values).content == note
        assert values["messages"][-1].content == DIRECT

    async def test_a_headless_turn_starts_no_run_nobody_approved(self, emitted_quietly, monkeypatch):
        monkeypatch.setattr("agent.core.deep.handoff.headless_turn_requested", lambda: True)
        commission = Commission()
        model = scripted(*_escalating(AIMessage(content=DIRECT)))

        values = await run_turn(outer_agent(model, [deep_research_tool(Inline(), commission=commission)]), QUESTION)

        assert commission.briefs == []
        assert _tool_result(values).content == HEADLESS_NOTE

    async def test_skip_clarifier_commissions_without_a_plan(self, emitted_quietly):
        commission = Commission()
        person = Person()

        values = await run_turn(
            outer_agent(scripted(*_escalating()), [deep_research_tool(Inline(), commission=commission)]),
            QUESTION,
            person=person,
            skip_clarifier=True,
        )

        assert person.prompts == [] and values["run_id"] == "run-1"


class TestCommissionRefusal:
    @pytest.mark.parametrize(
        ("reason", "note"),
        [("forbidden", DEEP_RESEARCH_UNAVAILABLE_NOTE), ("confined", CONFINED_DEEP_RESEARCH_NOTE)],
    )
    async def test_a_server_refusal_is_never_run_in_process(self, emitted_quietly, reason, note):
        inline = Inline()
        model = scripted(*_escalating(AIMessage(content=DIRECT)))
        tool = deep_research_tool(inline, commission=Commission(CommissionRefused(reason, "no")))

        values = await run_turn(outer_agent(model, [tool]), QUESTION, person=Person(APPROVE))

        assert inline.briefs == []
        assert _tool_result(values).content == note
        assert values["messages"][-1].content == DIRECT

    @pytest.mark.parametrize("reason", ["unreachable", "no_project", "no_envelope"])
    async def test_a_run_that_cannot_be_commissioned_researches_in_process_and_the_report_is_the_answer(
        self, emitted_quietly, reason
    ):
        inline = Inline()
        model = scripted(*_escalating(AIMessage(content="never written")))
        tool = deep_research_tool(inline, commission=Commission(CommissionRefused(reason, "down")))

        values = await run_turn(outer_agent(model, [tool]), QUESTION, person=Person(APPROVE))

        assert inline.briefs == [BRIEF]
        assert values["messages"][-1].content == "Deep report [1]."
        assert isinstance(values["messages"][-1], AIMessage)
        assert values["routing_decision"] == "deep"
        assert len(model.requests) == 1

    async def test_busy_is_relayed_with_its_retry(self, emitted_quietly):
        model = scripted(*_escalating(AIMessage(content="Gerade ausgelastet.")))
        busy = CommissionRefused("busy", "Zu viele laufende Recherchen.", retry_after_seconds=60)

        values = await run_turn(
            outer_agent(model, [deep_research_tool(Inline(), commission=Commission(busy))]),
            QUESTION,
            person=Person(APPROVE),
        )

        assert values["job_admission_rejected"] is True and values["retry_after_seconds"] == 60
        assert values.get("run_id") is None


class TestEscalationStatus:
    async def test_the_escalation_line_is_emitted_once_after_approval(self, emitted):
        await run_turn(
            outer_agent(scripted(*_escalating()), [deep_research_tool(Inline(), commission=Commission())]),
            QUESTION,
            person=Person(APPROVE),
        )

        assert [step.id for step in emitted.steps].count("status:escalation") == 1

    async def test_a_refused_call_emits_no_escalation(self, emitted):
        await run_turn(
            outer_agent(
                scripted(*_escalating(AIMessage(content=DIRECT))),
                [deep_research_tool(Inline(), commission=Commission())],
            ),
            QUESTION,
            deep_research_allowed=False,
        )

        assert "status:escalation" not in [step.id for step in emitted.steps]

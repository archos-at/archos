from __future__ import annotations

from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.agents.deep_researcher.models import DeepResearchAgentState
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.handoff import DEEP_RESEARCH
from agent.core.deep.handoff import PLAN_APPROVE as APPROVE
from agent.core.deep.handoff import deep_research_tool
from agent.turn.commission import CommissionedRun

FILED: list[str] = []


@tool("workspace__propose_file_change", description="Propose a change to a file.")
def propose(path: str) -> str:
    FILED.append(path)
    return f"Vorschlag {len(FILED)} für {path} eingereicht."


def _round(*calls: dict) -> AIMessage:
    return AIMessage(content="", tool_calls=list(calls))


def _results(values: dict, call_id: str) -> list[ToolMessage]:
    return [m for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == call_id]


class TestAProposalBesideAQuestionIsFiledOnce:
    async def test_resume_runs_the_question_and_never_the_proposal_again(self):
        FILED.clear()
        ask = call(ASK_USER, "a1", question="Welches Geschoss?", options=["EG", "OG"])
        model = scripted(
            _round(call("workspace__propose_file_change", "p1", path="plan.pdf"), ask), AIMessage("Fertig.")
        )
        person = Person("EG")

        values = await run_turn(outer_agent(model, [propose, deep_ask_user_tool]), "Änder den Plan.", person=person)

        assert len(person.prompts) == 1, "the question reached the person"
        assert FILED == ["plan.pdf"], "the proposal was filed once across the interrupt and the resume"
        assert len(_results(values, "p1")) == 1
        assert "EG" in _results(values, "a1")[0].content
        assert values["messages"][-1].content == "Fertig."


class TestAProposalBesideAPlanIsFiledOnce:
    async def test_approval_commissions_once_and_files_once(self, emitted):
        FILED.clear()
        commissioned: list[str] = []

        async def commission(question: str, *, data_sources=None) -> CommissionedRun:
            commissioned.append(question)
            return CommissionedRun(run_id="run-1", run_message_id=None, conversation_id="c1")

        async def inline(_state: DeepResearchAgentState) -> DeepResearchAgentState:
            raise AssertionError("never in process")

        research = call(DEEP_RESEARCH, "r1", brief="Holzbau", plan=["lesen"])
        model = scripted(_round(call("workspace__propose_file_change", "p1", path="plan.pdf"), research))

        values = await run_turn(
            outer_agent(model, [propose, deep_research_tool(inline, commission=commission)]),
            "Änder den Plan und recherchier.",
            person=Person(APPROVE),
        )

        assert FILED == ["plan.pdf"]
        assert commissioned == ["Holzbau"]
        assert values["run_id"] == "run-1"


class TestTheResumedLegKeepsTheTurnsBindings:
    async def test_a_tool_after_the_answer_reads_the_turns_context_vars(self):
        from agent.common.steering import SteerInbox
        from agent.common.steering import bind_steer_inbox
        from agent.common.steering import current_steer_inbox
        from agent.common.steering import unbind_steer_inbox

        seen: list[object] = []

        @tool("probe", description="Read the turn's bindings.")
        def probe() -> str:
            seen.append(current_steer_inbox())
            return "ok"

        ask = call(ASK_USER, "a1", question="Welches Geschoss?", options=["EG", "OG"])
        model = scripted(_round(ask), _round(call("probe", "x1")), AIMessage("Fertig."))
        inbox = SteerInbox()
        token = bind_steer_inbox(inbox)
        try:
            await run_turn(outer_agent(model, [probe, deep_ask_user_tool]), "Frage?", person=Person("EG"))
        finally:
            unbind_steer_inbox(token)

        assert seen == [inbox]

import pytest
from agent_testing.conversation import turn
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.agents.deep_researcher.models import DeepResearchAgentState
from agent.citations.entries import EmptySourceRegistryError
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE
from agent.core.conversation import ConversationGraph
from agent.core.conversation import _finalize_answer
from agent.core.models import ConversationState
from agent.core.models import ResearchAgentState


def _signals(**fields) -> ResearchAgentState:
    fields.setdefault("escalation_requested", False)
    return ResearchAgentState(messages=[], **fields)


class TestFinalizeAnswer:
    def test_a_graded_answer_lifts_pending_and_never_a_level(self):
        msg = AIMessage(content="OIB-Richtlinie 2 [1].\n\n[CONFIDENCE:high]")
        update = _finalize_answer(
            msg, _signals(answer_citation_grounded=True, answer_confidence_marker="high", confidence_pending=True)
        )
        assert update["confidence_pending"] is True
        assert "answer_confidence" not in update and "confidence_check" not in update
        assert update["escalate_to_deep"] is False
        assert update["messages"][0].content == "OIB-Richtlinie 2 [1]."

    def test_an_ungraded_answer_is_not_pending(self):
        msg = AIMessage(content="A plain answer with no marker.")
        update = _finalize_answer(msg, _signals(answer_citation_grounded=True))
        assert update["confidence_pending"] is False
        assert update["messages"][0].content == "A plain answer with no marker."

    def test_escalation_lifts_nothing_and_escalates(self):
        msg = AIMessage(content="Partial answer.\n[CONFIDENCE:low]\n[ESCALATE_TO_DEEP]")
        update = _finalize_answer(
            msg, _signals(escalation_requested=True, answer_citation_grounded=True, confidence_pending=True)
        )
        assert "confidence_pending" not in update
        assert update["escalate_to_deep"] is True
        assert update["messages"][0].content == "Partial answer."

    def test_non_string_content_passthrough(self):
        msg = AIMessage(content=[{"type": "text", "text": "structured"}])
        update = _finalize_answer(msg, _signals(answer_citation_grounded=True))
        assert "confidence_pending" not in update
        assert "escalate_to_deep" not in update

    def test_the_reason_rides_with_the_answer(self):
        update = _finalize_answer(
            AIMessage(content="OIB 2 [1]."),
            _signals(answer_confidence_marker_reason="Keine Quelle zur Sonderregel", confidence_pending=True),
        )
        assert update["answer_confidence_reason"] == "Keine Quelle zur Sonderregel"

    def test_escalation_drops_reason(self):
        update = _finalize_answer(
            AIMessage(content="Partial."),
            _signals(escalation_requested=True, answer_confidence_marker_reason="Grund"),
        )
        assert "answer_confidence_reason" not in update

    def test_an_empty_answer_is_an_error_turn(self):
        update = _finalize_answer(AIMessage(content="  \n[CONFIDENCE:high]"), _signals())
        assert update["routing_decision"] == "error"
        assert update["escalate_to_deep"] is False
        assert update["messages"][0].content == GENERIC_ERROR_MESSAGE


class TestConfidenceEndToEnd:
    @pytest.fixture
    def deep_fn(self):
        async def deep(state):
            return DeepResearchAgentState(messages=list(state.messages) + [AIMessage(content="Deep report.")])

        return deep

    def _research_returning(
        self,
        answer: str,
        *,
        escalation_requested: bool = False,
        confidence_reason: str | None = None,
        pending: bool = False,
    ):

        async def research(state_input):
            return ResearchAgentState(
                messages=list(state_input.messages) + [AIMessage(content=answer)],
                escalation_requested=escalation_requested,
                answer_confidence_marker_reason=confidence_reason,
                confidence_pending=pending,
            )

        return research

    async def _run(self, research, deep_fn, thread_id: str) -> ConversationState:
        agent = ConversationGraph(research_fn=research, deep_research_fn=deep_fn, clarifier_fn=None)
        return await turn(agent, ConversationState(messages=[HumanMessage(content="Frage?")]), thread_id=thread_id)

    @pytest.mark.asyncio
    async def test_a_graded_answer_reaches_the_conversation_state_as_pending(self, deep_fn):
        result = await self._run(self._research_returning("OIB 2 [1].", pending=True), deep_fn, "t1")
        assert result.confidence_pending is True
        assert not hasattr(result, "answer_confidence")

    @pytest.mark.asyncio
    async def test_escalation_branch_is_not_pending(self, deep_fn):
        research = self._research_returning("Partial.", escalation_requested=True, pending=True)
        result = await self._run(research, deep_fn, "t4")
        assert result.confidence_pending is False
        assert result.messages[-1].content == "Deep report."

    @pytest.mark.asyncio
    async def test_generic_error_branch_is_not_pending(self, deep_fn):
        async def research_raises(state_input):
            raise RuntimeError("boom")

        result = await self._run(research_raises, deep_fn, "t5")
        assert result.confidence_pending is False
        assert result.routing_decision == "error"

    @pytest.mark.asyncio
    async def test_empty_source_registry_error_is_not_pending(self, deep_fn):
        async def research_raises(state_input):
            raise EmptySourceRegistryError("research")

        result = await self._run(research_raises, deep_fn, "t6")
        assert result.confidence_pending is False

    @pytest.mark.asyncio
    async def test_a_leaked_text_marker_is_stripped_but_not_read(self, deep_fn):
        research = self._research_returning("Teilantwort.\n[CONFIDENCE:medium | aus dem Text]")
        result = await self._run(research, deep_fn, "s5")
        assert result.confidence_pending is False
        assert "[CONFIDENCE" not in result.messages[-1].content

    @pytest.mark.asyncio
    async def test_structured_reason_reaches_state(self, deep_fn):
        research = self._research_returning(
            "OIB 2 [1].", confidence_reason="Direkt durch OIB-RL 2 belegt", pending=True
        )
        result = await self._run(research, deep_fn, "s4")
        assert result.answer_confidence_reason == "Direkt durch OIB-RL 2 belegt"

    @pytest.mark.asyncio
    async def test_escalation_drops_reason(self, deep_fn):
        research = self._research_returning("Partial.", escalation_requested=True, confidence_reason="irrelevant")
        result = await self._run(research, deep_fn, "s6")
        assert result.answer_confidence_reason is None

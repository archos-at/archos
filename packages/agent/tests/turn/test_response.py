import uuid

import pytest
from agent_testing.turn_decision import signed_decision
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.common.canned_replies import NO_RESPONSE_TEXT
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.common.wire_v2 import RunHandoff
from agent.common.wire_v2 import card_key
from agent.common.wire_v2 import stamp
from agent.common.wire_v2 import to_frame
from agent.core.models import ConversationState
from agent.stages import TurnFacts
from agent.turn.response import answer_a_tool_works_for
from agent.turn.response import answer_message_id
from agent.turn.response import build_result
from agent.turn.response import finished
from agent.turn.response import post_answer_turn_facts
from agent.turn.response import turn_answer_message_id


def _state(**fields) -> ConversationState:
    fields.setdefault("messages", [HumanMessage(content="Frage?"), AIMessage(content="Mindestens 100 cm.")])
    return ConversationState(**fields)


def _result(cards=(), **fields):
    return build_result(_state(**fields), list(cards), "m1")


class TestBuildResult:
    def test_the_last_message_is_the_answer_and_cards_are_keyed(self):
        card = {"type": "checklist", "items": []}
        result = _result(cards=[card])
        assert result.message_id == "m1"
        assert result.text == "Mindestens 100 cm."
        assert [(c.key, c.card) for c in result.cards] == [(card_key(card), card)]

    def test_no_messages_is_said_so(self):
        assert build_result(_state(messages=[]), [], "m1").text == NO_RESPONSE_TEXT

    def test_every_state_field_reaches_the_result(self):
        ledger = [{"index": 0, "docs": [], "new_docs": []}]
        read = [{"document_id": "doc:base_corpus:oib-rl_2.pdf", "file_name": "oib-rl_2.pdf"}]
        result = _result(
            routing_decision="shallow",
            answer_confidence_reason="weil",
            confidence_pending=True,
            verified_sources=[{"content": "[OIB] a.pdf", "number": 1, "file_name": "a.pdf"}],
            read_sources=read,
            escalation_reason="zu breit",
            citations_removed={"count": 1, "reasons": ["no_passage"]},
            research_truncated=True,
            answer_meta={"kind": "ruling", "verdict": "40 m"},
            retrieval_ledger=ledger,
            reasoning_effort="high",
        )
        assert result.reasoning_effort == "high"
        assert (
            to_frame(stamp(finished(result), conversation_id="c", turn_id="t", seq=0, ts=0))["result"][
                "reasoning_effort"
            ]
            == "high"
        )
        assert result.routing_decision == "shallow"
        assert result.answer_confidence is None and result.confidence_pending is True
        assert result.answer_confidence_reason == "weil"
        assert result.sources[0].file_name == "a.pdf"
        assert result.read_sources == read
        assert result.escalation_reason == "zu breit"
        assert result.citations_removed.count == 1
        assert result.research_truncated is True
        assert result.answer_meta == {"kind": "ruling", "verdict": "40 m"}
        assert result.retrieval_ledger == ledger

    def test_a_retry_hint_only_rides_with_its_rejection(self):
        assert _result(retry_after_seconds=42).retry_after_seconds is None
        result = _result(job_admission_rejected=True, retry_after_seconds=42)
        assert result.job_admission_rejected is True
        assert result.retry_after_seconds == 42

    def test_a_mute_list_only_rides_with_the_list_it_mutes(self):
        assert _result(skills_hidden=["voice"]).skills_hidden == []
        result = _result(skills_activated=["voice", "x"], skills_hidden=["voice"])
        assert result.skills_activated == ["voice", "x"]
        assert result.skills_hidden == ["voice"]

    def test_the_run_hand_off_is_both_ids_or_neither(self):
        assert _result(run_id="run_1").run is None
        assert _result(run_id="run_1", run_message_id="msg_9").run == RunHandoff(run_id="run_1", run_message_id="msg_9")


class TestFinished:
    def test_an_answer_a_hand_off_and_a_queue_refusal(self):
        assert finished(_result()).outcome == "answered"
        assert finished(_result(run_id="r", run_message_id="m")).outcome == "handed_off"
        assert finished(_result(job_admission_rejected=True)).outcome == "refused"

    def test_a_question_left_open_ends_the_turn_awaiting_input_with_the_question_as_its_text(self):
        question = {"interaction_id": "i1", "input": "text", "text": "Welche Bauklasse?", "expires_at": 0}
        result = _result(messages=[HumanMessage(content="Frage?")], pending_interaction=question)
        assert finished(result).outcome == "awaiting_input"
        assert result.text == "Welche Bauklasse?"
        assert result.pending_interaction.interaction_id == "i1"

    def test_the_terminal_frame_carries_the_result(self):
        frame = to_frame(stamp(finished(_result()), conversation_id="c", turn_id="t", seq=1, ts=0))
        assert frame["result"] == {"message_id": "m1", "text": "Mindestens 100 cm."}


class TestAnswerMessageId:
    def test_it_is_the_persisted_rows_id(self):
        expected = str(uuid.uuid5(uuid.NAMESPACE_URL, "grid:assistant:conv:turn"))
        assert answer_message_id("conv", "turn") == expected
        assert answer_message_id("conv", None) == str(uuid.uuid5(uuid.NAMESPACE_URL, "grid:assistant:conv:default"))


class TestPostAnswerTurnFacts:
    def _facts(self, state, **overrides):
        kwargs = {
            "state": state,
            "query_text": "Wie hoch darf die Brüstung sein?",
            "cards": None,
        }
        kwargs.update(overrides)
        return post_answer_turn_facts(TurnFacts(project_id="proj_1"), **kwargs)

    def test_a_conversation_that_drew_on_another_project_crosses(self):
        from agent.knowledge.restricted_use import CrossProjectTurn
        from agent.knowledge.restricted_use import bind_cross_project_turn
        from agent.knowledge.restricted_use import reset_cross_project_turn

        assert self._facts(_state()).drew_on_other_projects is False
        token = bind_cross_project_turn(CrossProjectTurn(drew_on_others=True))
        try:
            assert self._facts(_state()).drew_on_other_projects is True
        finally:
            reset_cross_project_turn(token)
        assert self._facts(_state()).research_truncated is False

    def test_the_calls_this_turn_could_not_make_cross_and_the_ones_that_ran_do_not(self):
        from langchain_core.messages import ToolMessage

        asked = AIMessage(
            content="",
            tool_calls=[
                {"id": "c1", "name": "ris_lookup_tool", "args": {}},
                {"id": "c2", "name": "web_search", "args": {}},
                {"id": "c3", "name": "call_operation", "args": {"name": "cad-read", "input": {}}},
            ],
        )
        messages = [
            HumanMessage(content="Prüf die Treppe."),
            asked,
            ToolMessage(
                "Not executed: RIS was not consulted because …\nmore", tool_call_id="c1", name="ris_lookup_tool"
            ),
            ToolMessage("results", tool_call_id="c2", name="web_search"),
            ToolMessage(
                "No model is open.", tool_call_id="c3", name="call_operation", artifact={"settled": {"status": "error"}}
            ),
            AIMessage(content="Die Treppe konnte ich nicht prüfen."),
        ]
        facts = self._facts(_state(messages=messages))
        assert facts.refused_calls == (
            "ris_lookup_tool: Not executed: RIS was not consulted because …",
            "cad-read: No model is open.",
        )

    def test_emitted_card_types_cross(self):
        facts = self._facts(_state(), cards=[{"type": "follow_ups"}, {"type": "checklist"}, {}, "junk"])
        assert facts.emitted_card_types == frozenset({"follow_ups", "checklist"})

    def test_a_handed_off_turn_is_never_pending_a_level(self):
        result = build_result(_state(run_id="run_1", run_message_id="rm1", confidence_pending=True), [], "m1")
        assert result.confidence_pending is False

    def test_an_open_scope_crosses_as_no_restriction(self):
        assert self._facts(_state(collection_scope=["base_corpus", "proj_1"])).restriction.restricted is False
        assert self._facts(_state()).restriction.restricted is False

    def test_the_restriction_evidence_crosses(self):
        restricted_a = "proj_1_r0123456789ab"
        restricted_b = "proj_1_rba9876543210"
        restricted_c = "proj_1_rcccccccccccc"
        state = _state(
            collection_scope=["base_corpus", "proj_1", restricted_a, restricted_b, restricted_c],
            verified_sources=[{"collection": restricted_a}, {"collection": "base_corpus"}],
            read_sources=[{"collection": "proj_1"}],
            available_documents=[
                {"collection": restricted_c, "file_name": "prompt.pdf", "summary": "in the prompt"},
            ],
        )
        facts = self._facts(
            state,
            registry_collections=(restricted_b,),
            listed_documents=(
                {"collection": restricted_c, "file_name": "Vertrag.pdf", "summary": "Honorar"},
                {"collection": "proj_1", "file_name": "Plan.pdf", "summary": "open"},
            ),
        )
        evidence = facts.restriction
        assert evidence.scope == (restricted_a, restricted_b, restricted_c)
        assert evidence.read == (restricted_a, restricted_b)
        assert [doc.name for doc in evidence.documents] == ["Vertrag.pdf"]

    def test_restricted_memory_in_the_prompt_crosses_as_notes(self):
        restricted = "proj_1_r0123456789ab"
        digest = '- [restricted | decision | high | unverified] "Honorar pauschal."'
        facts = post_answer_turn_facts(
            TurnFacts(project_id="proj_1", memory_digest=digest),
            state=_state(collection_scope=["proj_1", restricted]),
            query_text="q",
            cards=[],
            restricted_memory_writes=("Vertragsstrafe 0,1 %",),
        )
        assert [(note.content, note.collections) for note in facts.restriction.notes] == [
            ("Honorar pauschal.", (restricted,)),
            ("Vertragsstrafe 0,1 %", (restricted,)),
        ]

    def test_notes_earlier_turns_were_shown_cross_with_their_own_collections(self):
        from agent.memory.restriction import RestrictedNote
        from agent.memory.shown_notes import ShownNotes

        earlier_folder = "proj_1_rba9876543210"
        overflowed = "proj_1_r00000000000f"
        facts = post_answer_turn_facts(
            TurnFacts(project_id="proj_1", memory_digest=None),
            state=_state(collection_scope=["proj_1"]),
            query_text="q",
            cards=[],
            earlier_restricted_notes=ShownNotes(
                notes=(RestrictedNote("Gehalt Bauleiter 5.200 brutto.", (earlier_folder,)),),
                overflowed=(overflowed,),
            ),
        )
        evidence = facts.restriction
        assert evidence.restricted
        assert evidence.scope == (earlier_folder, overflowed)
        assert evidence.read == (overflowed,)
        assert [(note.content, note.collections) for note in evidence.notes] == [
            ("Gehalt Bauleiter 5.200 brutto.", (earlier_folder,))
        ]

    def test_the_prompt_rows_stand_in_when_no_listing_was_bound(self):
        restricted = "proj_1_r0123456789ab"
        state = _state(
            collection_scope=["proj_1", restricted],
            available_documents=[{"collection": restricted, "file_name": "prompt.pdf", "summary": "s"}],
        )
        assert [doc.name for doc in self._facts(state).restriction.documents] == ["prompt.pdf"]


class TestTheAnswerAToolWorksFor:
    @pytest.fixture
    def decided(self):
        tokens = []
        yield lambda **said: tokens.append(bind_turn_decision(signed_decision(**said)))
        for token in reversed(tokens):
            reset_turn_decision(token)

    def test_is_the_one_the_turn_was_decided_for(self, decided):
        decided(answerMessageId="8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c")
        assert answer_a_tool_works_for("s_conv_1") == "8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c"

    @pytest.mark.parametrize(
        "said", [{"answerMessageId": None}, {"conversationId": "s_conv_2", "answerMessageId": "a"}]
    )
    def test_is_the_turns_own_where_the_decision_names_none_for_this_chat(self, decided, said):
        decided(**said)
        assert answer_a_tool_works_for("s_conv_1") == turn_answer_message_id("s_conv_1")

    def test_is_the_turns_own_without_a_decision(self):
        assert answer_a_tool_works_for("s_conv_1") == turn_answer_message_id("s_conv_1")

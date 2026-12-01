from __future__ import annotations

from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.common.message_utils import get_latest_user_query
from agent.common.message_utils import turn_question
from agent.common.question_language import question_language
from agent.common.steering import SteerNote
from agent.common.steering import ThreadAppendTransport
from agent.core.answer_check import _question
from agent.core.answer_pipeline import this_turn
from agent.core.history import prune_tool_results

GERMAN = "Welche Fluchtweglänge gilt im Erdgeschoss nach der Wiener Bauordnung?"
ENGLISH_STEER = "please only consider the second staircase on the north side"


def _steer(text: str = ENGLISH_STEER, steer_id: str = "s1") -> HumanMessage:
    return ThreadAppendTransport().deliver([SteerNote(steer_id=steer_id, text=text)], round_index=2, asker=None)[0]


def _thread() -> list:
    return [
        HumanMessage(content="Vorige Frage?"),
        AIMessage(content="Vorige Antwort."),
        HumanMessage(content=GERMAN),
        AIMessage(content="", tool_calls=[{"name": "look", "args": {}, "id": "l1"}]),
        ToolMessage(content="Seite 1", tool_call_id="l1"),
        _steer(),
    ]


class TestASteerIsNotTheQuestion:
    def test_the_turn_still_starts_at_the_question(self):
        messages = _thread()
        assert this_turn(messages) == messages[3:]

    def test_every_reader_of_the_question_reads_the_question(self):
        messages = _thread()
        assert turn_question(messages).content == GERMAN
        assert get_latest_user_query(messages) == GERMAN
        assert _question(messages) == GERMAN

    def test_an_english_steer_after_a_german_question_keeps_the_answer_german(self):
        assert question_language(_thread()).code == "de"
        assert question_language([HumanMessage(content=ENGLISH_STEER)]).code == "en"

    def test_pruning_counts_turns_by_questions_not_steers(self):
        messages = _thread()
        with_steer = prune_tool_results(messages, keep_turns=0)
        without = prune_tool_results([m for m in messages if m is not messages[-1]], keep_turns=0)
        assert with_steer[:-1] == without


class TestTheSteerMessage:
    def test_it_is_tagged_with_id_round_and_author(self):
        message = ThreadAppendTransport().deliver(
            [SteerNote(steer_id="s9", text=" die Treppe ", author="Bea")], round_index=3, asker="Anna"
        )[0]
        assert message.additional_kwargs["steer"] == {"steer_id": "s9", "round": 3, "author": "Bea"}
        assert message.id == "steer-s9"
        assert message.content == "die Treppe\n— Bea"

    def test_the_askers_own_steer_carries_no_name(self):
        message = ThreadAppendTransport().deliver(
            [SteerNote(steer_id="s9", text="die Treppe", author="Anna")], round_index=3, asker="Anna"
        )[0]
        assert message.content == "die Treppe"

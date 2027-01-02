from __future__ import annotations

import contextvars
from typing import Any

import pytest

from agent.common.bff_http import SignedEnvelope
from agent.common.wire_v2 import FocusPassage
from agent.common.wire_v2 import FocusRegion
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import TurnResult
from agent.common.wire_v2 import TurnTrigger
from agent.common.wire_v2 import UserMessage
from agent.knowledge.restricted_use import RestrictedUse
from agent.knowledge.restricted_use import bind_cross_project_turn
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_cross_project_turn
from agent.knowledge.restricted_use import reset_restricted_use
from agent.tools.workspace import client
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.client import WorkspaceError
from agent.turn import annotation_reply
from agent.turn.annotation_reply import MAX_REPLY_CHARS
from agent.turn.annotation_reply import ThreadReply
from agent.turn.annotation_reply import bind_thread_reply
from agent.turn.annotation_reply import fallback_reply_request
from agent.turn.annotation_reply import note_thread_post
from agent.turn.annotation_reply import post_fallback_reply
from agent.turn.annotation_reply import reset_thread_reply
from agent.turn.annotation_reply import settle_thread_reply
from agent.turn.annotation_reply import thread_text

ANNOTATION = "33333333-0000-4000-8000-000000000003"
DOCUMENT = "11111111-0000-4000-8000-000000000001"
ANSWER = "55555555-0000-4000-8000-000000000005"
ENVELOPE = SignedEnvelope(header="eyJzaWduZWQiOiJ0dXJuIn0", signature="c0ffee")


def _message(**fields: Any) -> UserMessage:
    return UserMessage(v=2, conversation_id="conv-1", message_id="t1", text="?", **fields)


def _thread_message(annotation_id: str = ANNOTATION) -> UserMessage:
    region = FocusRegion(page=2, x=0.1, y=0.2, w=0.3, h=0.2, annotation_id=annotation_id)
    return _message(focus_region=region, reply_in_thread=True, focus_document_id=DOCUMENT)


def _finished(text: str = "Die Breite reicht nicht [1].", outcome: str = "answered") -> RunFinishedBody:
    return RunFinishedBody(outcome=outcome, result=TurnResult(message_id=ANSWER, text=text))


def _settled(record: ThreadReply | None = None) -> ThreadReply:
    record = record or ThreadReply.requested_by(_thread_message())
    assert record is not None
    record.settled = True
    return record


def test_the_apology_for_a_crash_is_not_posted_as_the_threads_answer():
    crashed = RunFinishedBody(
        outcome="answered", result=TurnResult(message_id=ANSWER, text="Es ist ein Fehler.", routing_decision="error")
    )

    assert fallback_reply_request(_settled(), _finished(), answer_message_id=ANSWER) is not None
    assert fallback_reply_request(_settled(), crashed, answer_message_id=ANSWER) is None


@pytest.fixture(autouse=True)
def _nothing_restricted():
    use = bind_restricted_use(None)
    cross = bind_cross_project_turn(None)
    token = bind_thread_reply(None)
    yield
    reset_thread_reply(token)
    reset_cross_project_turn(cross)
    reset_restricted_use(use)


@pytest.fixture
def posted(monkeypatch) -> list[tuple[str, dict[str, Any], SignedEnvelope, str | None]]:
    made: list[tuple[str, dict[str, Any], SignedEnvelope, str | None]] = []

    def fake(name: str, arguments: dict[str, Any], envelope: SignedEnvelope, **kwargs: Any) -> ToolResult:
        made.append((name, arguments, envelope, kwargs.get("answer_message_id")))
        return ToolResult(text="{}", structured={"id": "r_1", "annotationId": ANNOTATION})

    monkeypatch.setattr(client, "call_tool_result", fake)
    return made


class TestWhichTurnAsks:
    def test_a_thread_question_names_its_mark_and_document(self) -> None:
        record = ThreadReply.requested_by(_thread_message())

        assert record is not None
        assert (record.annotation_id, record.document_id) == (ANNOTATION, DOCUMENT)
        assert not record.answered and not record.settled

    def test_a_wake_about_words_names_its_thread_by_what_woke_it(self) -> None:
        record = ThreadReply.requested_by(
            _message(
                focus_passage=FocusPassage(text="Die Tür ist breit"),
                reply_in_thread=True,
                trigger=TurnTrigger(kind="thread_mention", event_id="r-1", annotation_id=ANNOTATION),
                focus_document_id=DOCUMENT,
            )
        )

        assert record is not None
        assert (record.annotation_id, record.document_id) == (ANNOTATION, DOCUMENT)

    @pytest.mark.parametrize(
        "fields",
        [
            {},
            {"trigger": TurnTrigger(kind="thread_mention", event_id="r-1", annotation_id=ANNOTATION)},
            {"reply_in_thread": True, "trigger": TurnTrigger(kind="assigned", event_id="r-1")},
            {"reply_in_thread": True},
            {"focus_region": FocusRegion(page=1, x=0, y=0, w=1, h=1, annotation_id=ANNOTATION)},
            {"focus_region": FocusRegion(page=1, x=0, y=0, w=1, h=1), "reply_in_thread": True},
        ],
    )
    def test_no_other_turn_keeps_a_record(self, fields) -> None:
        assert ThreadReply.requested_by(_message(**fields)) is None


class TestTheDecision:
    def test_an_answered_turn_that_never_replied_posts_its_answer(self, posted) -> None:
        request = fallback_reply_request(_settled(), _finished(), answer_message_id=ANSWER)

        assert request == {
            "name": "issue-comment-change",
            "input": {
                "act": "add",
                "id": DOCUMENT,
                "annotationId": ANNOTATION,
                "body": "Die Breite reicht nicht.",
                "idempotencyKey": f"{ANSWER}:thread-reply",
            },
        }

    def test_a_thread_without_its_document_posts_nothing(self) -> None:
        record = _settled(ThreadReply(annotation_id=ANNOTATION))

        assert fallback_reply_request(record, _finished(), answer_message_id=ANSWER) is None

    def test_a_turn_the_tool_already_answered_posts_nothing(self) -> None:
        record = _settled()
        token = bind_thread_reply(record)
        try:
            note_thread_post(ANNOTATION.upper())
        finally:
            reset_thread_reply(token)

        assert record.answered
        assert fallback_reply_request(record, _finished(), answer_message_id=ANSWER) is None

    def test_a_reply_on_another_mark_does_not_count(self) -> None:
        record = _settled()
        token = bind_thread_reply(record)
        try:
            note_thread_post("99999999-0000-4000-8000-000000000009")
        finally:
            reset_thread_reply(token)

        assert fallback_reply_request(record, _finished(), answer_message_id=ANSWER) is not None

    def test_a_turn_that_asked_nothing_posts_nothing(self) -> None:
        assert fallback_reply_request(None, _finished(), answer_message_id=ANSWER) is None

    @pytest.mark.parametrize("outcome", ["cancelled", "refused"])
    def test_only_an_answered_turn_posts(self, outcome) -> None:
        assert fallback_reply_request(_settled(), _finished(outcome=outcome), answer_message_id=ANSWER) is None

    @pytest.mark.parametrize("text", ["", "   ", "[1] [[card:1]]", "[[callout]]\n[2]"])
    def test_an_empty_answer_posts_nothing(self, text) -> None:
        assert fallback_reply_request(_settled(), _finished(text), answer_message_id=ANSWER) is None

    def test_a_record_its_turn_never_settled_posts_nothing(self) -> None:
        record = ThreadReply.requested_by(_thread_message())

        assert fallback_reply_request(record, _finished(), answer_message_id=ANSWER) is None

    @pytest.mark.parametrize("use", [{"confined": True}, {"admitted": {"r_1"}}])
    def test_a_confined_conversation_posts_nothing_where_everyone_reads(self, use) -> None:
        record = ThreadReply.requested_by(_thread_message())
        bind_restricted_use(
            RestrictedUse(organization_id="o", user_id="u", conversation_id="c", project_id=None, **use)
        )
        token = bind_thread_reply(record)
        try:
            settle_thread_reply()
        finally:
            reset_thread_reply(token)

        assert record.settled and record.refusal is not None
        assert fallback_reply_request(record, _finished(), answer_message_id=ANSWER) is None

    def test_an_open_conversation_settles_to_yes(self) -> None:
        record = ThreadReply.requested_by(_thread_message())
        token = bind_thread_reply(record)
        try:
            settle_thread_reply()
        finally:
            reset_thread_reply(token)

        assert record.settled and record.refusal is None


class TestTheText:
    def test_markers_go_and_the_prose_stays(self) -> None:
        text = "Die Tür ist zu schmal [1][2]. Siehe [[card:1]]\n\n\n\nOIB-RL 4 verlangt 0,90 m [3, 4]."

        assert thread_text(text) == "Die Tür ist zu schmal. Siehe\n\nOIB-RL 4 verlangt 0,90 m."

    def test_a_long_answer_is_cut_to_what_the_route_takes(self) -> None:
        cut = thread_text("Wort " * 1000)

        assert len(cut) <= MAX_REPLY_CHARS == 2000
        assert cut.endswith("…")


class TestThePost:
    async def test_it_goes_out_as_the_asker_with_the_envelope_echoed(self, posted) -> None:
        assert await post_fallback_reply(_settled(), _finished(), answer_message_id=ANSWER, envelope=ENVELOPE)

        [(name, arguments, envelope, answer)] = posted
        assert (name, envelope, answer) == ("call-operation", ENVELOPE, ANSWER)
        assert (arguments["name"], arguments["input"]["act"]) == ("issue-comment-change", "add")
        assert arguments["input"]["annotationId"] == ANNOTATION

    async def test_without_an_envelope_nothing_is_sent(self, posted) -> None:
        assert not await post_fallback_reply(_settled(), _finished(), answer_message_id=ANSWER, envelope=None)
        assert posted == []

    @pytest.mark.parametrize("error", [WorkspaceError("gone", status=404), RuntimeError("boom")])
    async def test_a_refused_or_broken_post_never_raises(self, monkeypatch, error) -> None:
        def failing(*_: Any, **__: Any) -> ToolResult:
            raise error

        monkeypatch.setattr(client, "call_tool_result", failing)

        assert not await post_fallback_reply(_settled(), _finished(), answer_message_id=ANSWER, envelope=ENVELOPE)

    async def test_a_refusal_from_the_door_is_not_a_reply(self, monkeypatch) -> None:
        def refusing(*_: Any, **__: Any) -> ToolResult:
            return ToolResult(text="Error: Not possible.", is_error=True, problem={"status": 403})

        monkeypatch.setattr(client, "call_tool_result", refusing)

        assert not await post_fallback_reply(_settled(), _finished(), answer_message_id=ANSWER, envelope=ENVELOPE)


class TestPerTurn:
    def test_a_record_bound_for_one_turn_is_not_the_next_turns(self) -> None:
        first = ThreadReply.requested_by(_thread_message())
        assert first is not None

        def turn(record: ThreadReply | None) -> None:
            bind_thread_reply(record)
            note_thread_post(ANNOTATION)

        contextvars.copy_context().run(turn, None)
        assert not first.answered
        contextvars.copy_context().run(turn, first)
        assert first.answered
        settle_thread_reply()
        assert not first.settled

    def test_a_turn_without_a_thread_marks_and_settles_nothing(self, monkeypatch) -> None:
        emitted: list[Any] = []
        monkeypatch.setattr(annotation_reply, "emit_scores", lambda *scores, **_: emitted.append(scores))

        note_thread_post(ANNOTATION)
        settle_thread_reply()

        assert emitted == []

from typing import Any

import pytest

import agent.knowledge.project_memory as pm
from agent.memory import notes
from agent.tools.workspace import client
from agent.tools.workspace.client import ToolResult

_ENVELOPE = ("eyJzaWduZWQiOiJ0dXJuIn0", "c0ffee")
_ANSWER = "66666666-0000-4000-8000-000000000006"
_RESTRICTED = "proj_p1_r0123456789ab"


class _Door:
    def __init__(self) -> None:
        self.answer = ToolResult(
            text="ok", structured={"item": {"id": "item-1"}, "supersededId": None, "created": True}
        )
        self.calls: list[dict[str, Any]] = []

    def __call__(self, tool: str, arguments: dict[str, Any], envelope: Any, **headers: Any) -> ToolResult:
        self.calls.append({"tool": tool, "arguments": arguments, "envelope": envelope, **headers})
        return self.answer


@pytest.fixture
def door(monkeypatch):
    fake = _Door()
    monkeypatch.setattr(client, "call_tool_result", fake)
    return fake


def _refused(status: int, code: str) -> ToolResult:
    return ToolResult(text=f"refused ({status})", is_error=True, problem={"status": status, "code": code})


def _note(**fields: Any) -> str | None:
    return notes.insert_memory_item(
        envelope=_ENVELOPE, project_id="p1", kind="decision", content=" Flat roof. ", **fields
    )


class TestProjectNote:
    def test_goes_through_the_persons_operation_with_the_turns_envelope_and_answer(self, door):
        token = pm.begin_turn_memory_log(answer_message_id=_ANSWER)
        try:
            assert _note(topic="  Dach ", salience=1.7, provenance_type="distillation") == "item-1"
        finally:
            pm.end_turn_memory_log(token)

        (call,) = door.calls
        assert (call["tool"], call["envelope"], call["answer_message_id"]) == ("call-operation", _ENVELOPE, _ANSWER)
        assert call["program"] is True
        assert call["arguments"] == {
            "name": "memory-change",
            "input": {
                "act": "create",
                "body": {
                    "scope": "project",
                    "projectId": "p1",
                    "kind": "decision",
                    "content": "Flat roof.",
                    "confidence": "medium",
                    "provenanceType": "distillation",
                    "salience": 1.0,
                    "topic": "Dach",
                },
            },
        }

    def test_sends_a_restriction_sorted_and_unique_with_the_judges_verdict(self, door):
        verdict = {"verdict": "drawn", "judgedCollections": [_RESTRICTED], "drawnCollections": [_RESTRICTED]}

        _note(restricted_collections=[_RESTRICTED, "proj_p1_r000000000000", _RESTRICTED], restriction_judge=verdict)

        body = door.calls[0]["arguments"]["input"]["body"]
        assert body["restrictedCollections"] == ["proj_p1_r000000000000", _RESTRICTED]
        assert body["restrictionJudge"] == verdict

    def test_personal_data_is_never_sent(self, door):
        assert (
            notes.insert_memory_item(
                envelope=_ENVELOPE, project_id="p1", kind="decision", content="Reachable at huber@example.com."
            )
            is None
        )
        assert door.calls == []

    def test_an_unknown_project_records_nothing_and_any_other_refusal_is_raised_with_its_code(self, door):
        door.answer = _refused(404, "NOT_FOUND")
        assert _note() is None

        door.answer = _refused(403, "TEMPORARY_CONVERSATION")
        with pytest.raises(notes.NoteRefused) as refused:
            _note()
        assert (refused.value.status, refused.value.code) == (403, "TEMPORARY_CONVERSATION")

    def test_a_created_note_is_entered_in_the_turns_ledger_as_it_was_stored(self, door):
        token = pm.begin_turn_memory_log()
        try:
            _note(restricted_collections=[_RESTRICTED])
            assert pm.turn_memory_notes() == (
                pm.TurnMemoryNote(id="item-1", kind="decision", content="Flat roof.", scope="project", restricted=True),
            )
            assert pm.turn_restricted_memory_writes() == ("Flat roof.",)
        finally:
            pm.end_turn_memory_log(token)

    def test_a_note_counts_as_replacing_one_only_when_the_route_retired_it(self, door):
        token = pm.begin_turn_memory_log()
        try:
            door.answer = ToolResult(text="ok", structured={"item": {"id": "a"}, "supersededId": "old"})
            _note(supersedes_content="Pitched roof.")
            door.answer = ToolResult(text="ok", structured={"item": {"id": "b"}, "supersededId": None})
            _note(supersedes_content="No such note.")
            assert [note.supersedes for note in pm.turn_memory_notes()] == ["Pitched roof.", None]
        finally:
            pm.end_turn_memory_log(token)

    def test_outside_a_turn_a_write_names_no_answer_and_enters_no_ledger(self, door):
        assert _note() == "item-1"
        assert door.calls[0]["answer_message_id"] is None
        assert pm.turn_memory_notes() == ()


class TestPersonalNote:
    def _write(self, content: str = " Leads the permit phase. ", **fields: Any):
        return notes.insert_personal_memory_item(envelope=_ENVELOPE, kind="profile", content=content, **fields)

    def test_is_sent_with_the_envelope_and_names_no_owner(self, door):
        door.answer = ToolResult(text="ok", structured={"item": {"id": "n-1"}, "created": False})

        assert self._write(topic=" Rolle ") == notes.PersonalMemoryWrite(id="n-1", created=False)
        assert door.calls[0]["arguments"] == {
            "name": "memory-change",
            "input": {
                "act": "create",
                "body": {
                    "scope": "personal",
                    "kind": "profile",
                    "content": "Leads the permit phase.",
                    "provenanceType": "agent",
                    "topic": "Rolle",
                },
            },
        }

    def test_a_secret_is_never_sent_and_a_project_kind_is_a_defect(self, door):
        assert self._write("The portal password is hunter2.") is None
        with pytest.raises(ValueError):
            notes.insert_personal_memory_item(envelope=_ENVELOPE, kind="decision", content="Flat roof.")
        assert door.calls == []

    def test_an_answer_without_an_id_is_not_a_write(self, door):
        door.answer = ToolResult(text="ok", structured={"created": True})

        with pytest.raises(notes.NoteRefused):
            self._write()

    def test_never_enters_the_ledger_the_stage_frame_is_made_of(self, door):
        token = pm.begin_turn_memory_log(answer_message_id=_ANSWER)
        try:
            self._write()
            assert pm.turn_memory_notes() == ()
            assert pm.turn_memory_writes() == ("Leads the permit phase.",)
        finally:
            pm.end_turn_memory_log(token)
        assert door.calls[0]["answer_message_id"] == _ANSWER


class TestForget:
    @pytest.mark.parametrize(
        ("answer", "forgot"),
        [
            ({"removedId": "n-1", "refused": None}, notes.PersonalMemoryForget(removed_id="n-1", refused=None)),
            ({"removedId": None, "refused": "curated"}, notes.PersonalMemoryForget(removed_id=None, refused="curated")),
        ],
    )
    def test_says_what_became_of_the_quoted_note(self, door, answer, forgot):
        door.answer = ToolResult(text="ok", structured=answer)

        assert notes.forget_personal_memory_item(envelope=_ENVELOPE, content=" Maße in m. ") == forgot
        assert door.calls[0]["arguments"] == {
            "name": "personal-memory-change",
            "input": {"act": "forget", "body": {"content": "Maße in m."}},
        }

    def test_an_answer_naming_neither_is_a_refusal(self, door):
        door.answer = ToolResult(text="ok", structured={})

        with pytest.raises(notes.NoteRefused):
            notes.forget_personal_memory_item(envelope=_ENVELOPE, content="Maße in m.")


@pytest.mark.parametrize(
    ("content", "personal_data", "secret"),
    [
        ("Reachable at huber@example.com.", True, False),
        ("Call +43 660 1234567 before noon.", True, False),
        ("The portal password is hunter2.", True, True),
        ("IBAN AT611904300234573201 is the fee account.", True, True),
        ("Leads the permit phase and prefers short answers.", False, False),
        ("The permit deadline is 12/03/2027.", False, False),
    ],
)
def test_the_secret_shapes_are_the_part_of_the_denylist_personal_memory_keeps(content, personal_data, secret):
    assert pm.looks_like_personal_data(content) is personal_data
    assert pm.looks_like_secret(content) is secret

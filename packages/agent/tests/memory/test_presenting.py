import json
from pathlib import Path
from typing import Any

import pytest

import agent.knowledge.project_memory as pm
import agent.project_context as pc
from agent.knowledge import restricted_use
from agent.memory import presenting
from agent.tools.workspace import client
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult

_HEADER, _SIGNATURE = "eyJzaWduZWQiOiJ0dXJuIn0", "c0ffee"
_RESTRICTED = "proj_abc_r0123456789ab"
_RESTRICTED_SCOPE = ["base_corpus", "proj_abc", _RESTRICTED, "s_c1"]
_CONTRACT_ROW = {"collection": _RESTRICTED, "file_name": "Honorarvertrag.pdf", "summary": "Honorar 184.000 EUR"}
_PROPOSALS_SCHEMA = Path(__file__).resolve().parents[4] / "apps/workspace/tests/fixtures/proposals.schema.json"
_PROPOSAL_ID = "55555555-0000-4000-8000-000000000005"
_NOTE = {"kind": "derived_fact", "content": "The roof load is 2 kN/m2."}
_WRITTEN = ToolResult(text="ok", structured={"item": {"id": "item-1"}, "supersededId": None, "created": True})


def _refused(status: int, code: str) -> ToolResult:
    return ToolResult(text=f"refused ({status})", is_error=True, problem={"status": status, "code": code})


class _Door:
    def __init__(self, *answers: ToolResult) -> None:
        self.answers = list(answers) or [_WRITTEN]
        self.calls: list[dict[str, Any]] = []

    def __call__(self, tool: str, arguments: dict[str, Any], envelope: Any, **_: Any) -> ToolResult:
        self.calls.append(arguments)
        return self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]


@pytest.fixture
def door(monkeypatch):
    monkeypatch.setattr(pc, "get_project_id_from_context", lambda: "p1")
    monkeypatch.setattr(pc, "get_organization_id_from_context", lambda: "o1")
    monkeypatch.setattr(pc, "get_conversation_id_from_context", lambda: "c1")
    monkeypatch.setattr(pc, "get_request_envelope_from_context", lambda: (_HEADER, _SIGNATURE))
    monkeypatch.setattr(restricted_use, "drew_on_other_projects", lambda: False)
    monkeypatch.setattr(presenting, "drew_on_other_projects", lambda: False)
    fake = _Door()
    monkeypatch.setattr(workspace, "call_tool_result", fake)
    monkeypatch.setattr(client, "call_tool_result", fake)
    return fake


async def _call(name: str, body: dict[str, Any], **given: Any) -> str:
    return await workspace.run_call(name, {"body": body, **given})


async def _note(scope: str, body: dict[str, Any], **given: Any) -> str:
    return await _call("memory-change", {"scope": scope, **body}, act="create", **given)


def _patch_scope(monkeypatch, scope):
    from agent.knowledge import scoping

    monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: scope)


def _patch_turn(monkeypatch, *, read=(), rows=(_CONTRACT_ROW,), judge=None):
    from agent.citations import session
    from agent.citations.entries import SourceEntry
    from agent.knowledge import turn_inventory

    _patch_scope(monkeypatch, _RESTRICTED_SCOPE)
    monkeypatch.setattr(session, "get_turn_captures", lambda: [SourceEntry(collection=name) for name in read])
    monkeypatch.setattr(session, "get_session_registry", lambda: None)
    monkeypatch.setattr(turn_inventory, "get_turn_documents", lambda: tuple(rows))
    monkeypatch.setattr(presenting, "_turn_judge_llm", lambda: judge)


class _Judge:
    def __init__(self, documents_per_note):
        self._reply = json.dumps({"notes": [{"note": 1, "documents": documents_per_note}]})

    def bind(self, **_kwargs):
        return self

    async def ainvoke(self, _messages):
        return type("_R", (), {"content": self._reply})()


class TestProjectNote:
    async def test_is_written_into_the_turns_project_and_kept_on_the_turns_ledger(self, door):
        token = pm.begin_turn_memory_log()
        try:
            result = await _note("project", {**_NOTE, "supersedesContent": "The roof load is 1 kN/m2."})
            notes = pm.turn_memory_notes()
        finally:
            pm.end_turn_memory_log(token)

        (sent,) = door.calls
        assert sent["name"] == "memory-change"
        assert sent["input"] == {
            "act": "create",
            "body": {
                "scope": "project",
                "projectId": "p1",
                **_NOTE,
                "supersedesContent": "The roof load is 1 kN/m2.",
            },
        }
        assert result == (
            "Recorded derived_fact in project memory, replacing the earlier note where it still matched; "
            "the project's members can read it."
        )
        assert [note.id for note in notes] == ["item-1"]

    async def test_refuses_another_project_and_none(self, door, monkeypatch):
        assert await _note("project", {**_NOTE, "projectId": "p2"}) == presenting.OTHER_PROJECT_RESULT
        monkeypatch.setattr(pc, "get_project_id_from_context", lambda: None)
        assert await _note("project", _NOTE) == presenting.NO_PROJECT_RESULT
        assert door.calls == []

    @pytest.mark.parametrize("content", ["Erreichbar unter max.muster@example.com.", "IBAN AT61 1904 3002 3457 3201"])
    async def test_personal_data_is_kept_from_shared_memory_and_names_the_personal_note(self, door, content):
        result = await _note("project", {**_NOTE, "content": content})

        assert result.startswith("Not saved: the finding looks like personal data")
        assert "scope personal" in result
        assert door.calls == []

    async def test_a_temporary_or_cross_project_conversation_keeps_nothing_and_calls_nobody(self, door, monkeypatch):
        token = pm.begin_turn_memory_log(temporary=True)
        try:
            assert await _note("project", _NOTE) == presenting.TEMPORARY_RESULT
        finally:
            pm.end_turn_memory_log(token)
        monkeypatch.setattr(presenting, "drew_on_other_projects", lambda: True)
        assert await _note("organization", _NOTE) == presenting.CROSS_PROJECT_RESULT
        assert door.calls == []

    @pytest.mark.parametrize(
        ("answer", "said"),
        [
            (_refused(403, "TEMPORARY_CONVERSATION"), presenting.TEMPORARY_RESULT),
            (_refused(409, "CROSS_PROJECT_MEMORY"), presenting.CROSS_PROJECT_RESULT),
            (_refused(403, "FORBIDDEN"), presenting.FORBIDDEN_RESULT),
            (_refused(404, "NOT_FOUND"), presenting.UNKNOWN_PROJECT_RESULT),
            (_refused(500, "INTERNAL_ERROR"), presenting.UNAVAILABLE_RESULT),
        ],
    )
    async def test_the_doors_refusal_is_worded_for_the_model(self, door, answer, said):
        door.answers = [answer]

        assert await _note("project", _NOTE) == said

    async def test_a_note_that_only_refreshed_one_held_is_left_off_the_ledger(self, door):
        door.answers = [
            ToolResult(text="ok", structured={"item": {"id": "item-9"}, "supersededId": None, "created": False})
        ]
        token = pm.begin_turn_memory_log()
        try:
            await _note("project", _NOTE)
            assert (pm.turn_memory_notes(), pm.turn_refreshed_memory_ids()) == ((), frozenset({"item-9"}))
        finally:
            pm.end_turn_memory_log(token)


class TestRestriction:
    async def test_a_finding_from_a_read_restricted_folder_is_restricted_memory(self, door, monkeypatch):
        _patch_turn(monkeypatch, read=[_RESTRICTED])

        result = await _note("project", _NOTE)

        assert door.calls[0]["input"]["body"]["restrictedCollections"] == [_RESTRICTED]
        assert "restrictionJudge" not in door.calls[0]["input"]["body"]
        assert result.startswith("Recorded derived_fact in project memory. It draws on a restricted folder")

    @pytest.mark.parametrize(
        ("judge", "expected", "verdict"),
        [(_Judge([1]), [_RESTRICTED], "drawn"), (_Judge([]), None, "none"), (None, [_RESTRICTED], "failed")],
    )
    async def test_a_listed_but_unread_folder_is_judged(self, door, monkeypatch, judge, expected, verdict):
        _patch_turn(monkeypatch, judge=judge)

        await _note("project", _NOTE)

        body = door.calls[0]["input"]["body"]
        assert body.get("restrictedCollections") == expected
        assert body["restrictionJudge"] == {
            "verdict": verdict,
            "judgedCollections": [_RESTRICTED],
            "drawnCollections": [_RESTRICTED] if verdict == "drawn" else [],
        }

    async def test_a_restricted_organization_finding_is_kept_as_restricted_project_memory(self, door, monkeypatch):
        _patch_turn(monkeypatch, read=[_RESTRICTED])

        result = await _note("organization", _NOTE)

        (sent,) = door.calls
        assert (sent["name"], sent["input"]["body"]["scope"], sent["input"]["body"]["projectId"]) == (
            "memory-change",
            "project",
            "p1",
        )
        assert sent["input"]["body"]["restrictedCollections"] == [_RESTRICTED]
        assert "not organization-wide" in result

    async def test_a_restricted_organization_finding_without_a_project_is_not_saved(self, door, monkeypatch):
        _patch_turn(monkeypatch, read=[_RESTRICTED])
        monkeypatch.setattr(pc, "get_project_id_from_context", lambda: None)

        assert await _note("organization", _NOTE) == presenting.RESTRICTED_NO_PROJECT_RESULT
        assert door.calls == []

    async def test_an_open_turn_asks_no_judge_and_sends_no_restriction(self, door, monkeypatch):
        _patch_scope(monkeypatch, ["base_corpus", "proj_abc"])

        await _note("organization", _NOTE)

        assert door.calls[0]["input"]["body"] == {"scope": "organization", **_NOTE}


@pytest.fixture
def proposals(door, monkeypatch):
    from agent.cards.registry import CardRegistry
    from agent.cards.registry import reset_card_registry
    from agent.cards.registry import set_card_registry

    registry = CardRegistry()
    token = set_card_registry(registry)
    yield type("Proposals", (), {"registry": registry})
    reset_card_registry(token)


class TestOrganizationNoteTheDeploymentHolds:
    async def test_becomes_a_memory_proposal_the_person_decides(self, door, proposals):
        from jsonschema import Draft202012Validator

        created = ToolResult(text="ok", structured={"id": _PROPOSAL_ID, "status": "proposed"})
        door.answers = [_refused(403, "ORG_MEMORY_DISABLED"), created]
        note = {"kind": "decision", "content": "Das Büro plant in Achsmaßen.", "confidence": "high"}

        result = await _note("organization", {**note, "supersedesContent": "Das Büro plant in Rohbaumaßen."})

        _written, proposed = door.calls
        assert (proposed["name"], proposed["input"]["act"]) == ("proposal-change", "create")
        body = {key: value for key, value in proposed["input"].items() if key != "act"}
        schema = json.loads(_PROPOSALS_SCHEMA.read_text(encoding="utf-8"))
        contract = {**schema["$defs"]["CreateProposalRequest"], "$defs": schema["$defs"]}
        assert [error.message for error in Draft202012Validator(contract).iter_errors(body)] == []
        assert body["payload"] == {"scope": "organization", **note, "supersedes": "Das Büro plant in Rohbaumaßen."}
        (card,) = proposals.registry.snapshot()
        assert (card["type"], card["proposal_id"]) == ("memory_proposal", _PROPOSAL_ID)
        assert result == presenting.CARD_SHOWN_RESULT

    async def test_without_a_card_it_says_it_was_not_saved(self, door):
        door.answers = [_refused(403, "ORG_MEMORY_DISABLED")]

        result = await _note("organization", _NOTE)

        assert result == presenting.ORG_DISABLED_RESULT


class TestPersonalNote:
    async def test_is_written_as_asked_and_kept_on_the_turns_ledger(self, door):
        token = pm.begin_turn_memory_log()
        try:
            result = await _note("personal", {"kind": "preference", "content": " Maße in cm. ", "topic": "Maße"})
            assert pm.turn_memory_writes() == ("Maße in cm.",)
        finally:
            pm.end_turn_memory_log(token)
        assert door.calls[0]["input"] == {
            "act": "create",
            "body": {"scope": "personal", "kind": "preference", "content": "Maße in cm.", "topic": "Maße"},
        }
        assert result == "Recorded preference in personal memory; only this person can read it."

    @pytest.mark.parametrize(
        ("created", "said"),
        [
            (True, "Recorded preference in personal memory, replacing the earlier note; only this person can read it."),
            (
                False,
                "Personal memory already held this preference; the note it corrects was removed. "
                "Only this person can read it.",
            ),
        ],
    )
    async def test_a_correction_names_the_note_it_replaces(self, door, created, said):
        door.answers = [ToolResult(text="ok", structured={"item": {"id": "n-1"}, "created": created})]
        note = {
            "kind": "preference",
            "content": "Mit Vornamen ansprechen.",
            "supersedesContent": "Mit Lord ansprechen.",
        }

        result = await _note("personal", note)

        assert door.calls[0]["input"]["body"] == {"scope": "personal", **note}
        assert result == said

    @pytest.mark.parametrize(
        ("answer", "said"),
        [
            (_refused(404, "NOT_FOUND"), presenting.PERSONAL_NOT_FOUND_RESULT.format(field="supersedesContent")),
            (_refused(409, "CONFLICT"), presenting.PERSONAL_CURATED_RESULT),
        ],
    )
    async def test_a_correction_the_door_refuses_says_why(self, door, answer, said):
        door.answers = [answer]
        note = {"kind": "preference", "content": "Mit Vornamen ansprechen.", "supersedesContent": "Mit Lord."}

        assert await _note("personal", note) == said

    async def test_says_when_the_person_already_held_it(self, door):
        door.answers = [ToolResult(text="ok", structured={"item": {"id": "n-1"}, "created": False})]

        result = await _note("personal", {"kind": "profile", "content": "Im Büro für Brandschutz zuständig."})

        assert result.startswith("Personal memory already held this profile; it was refreshed.")

    async def test_may_hold_contact_details_but_never_a_secret(self, door):
        await _note("personal", {"kind": "profile", "content": "Erreichbar unter max@example.com."})
        assert len(door.calls) == 1
        assert await _note("personal", {"kind": "profile", "content": "Passwort: hunter2!"}) == presenting.SECRET_RESULT
        assert len(door.calls) == 1

    async def test_a_temporary_conversation_keeps_nothing(self, door):
        door.answers = [_refused(403, "TEMPORARY_CONVERSATION")]
        assert await _note("personal", {"kind": "preference", "content": "Kurz."}) == presenting.TEMPORARY_RESULT


class TestScope:
    async def test_an_unknown_scope_saves_nothing(self, door):
        from agent.memory import scoped_notes

        assert await _note("team", _NOTE) == scoped_notes.UNKNOWN_SCOPE_RESULT
        assert door.calls == []

    async def test_a_personal_note_drops_what_only_shared_notes_carry(self, door):
        await _note("personal", {"kind": "preference", "content": "Kurz.", "confidence": "high", "projectId": "p1"})

        assert door.calls[0]["input"] == {
            "act": "create",
            "body": {"scope": "personal", "kind": "preference", "content": "Kurz."},
        }

    async def test_the_presenter_key_never_reaches_the_door(self, door):
        await _note("organization", _NOTE)

        assert set(door.calls[0]) == {"name", "input"}


class TestForget:
    @pytest.mark.parametrize(
        ("answer", "said"),
        [
            ({"removedId": "n-1", "refused": None}, presenting.PERSONAL_REMOVED_RESULT),
            ({"removedId": None, "refused": "curated"}, presenting.PERSONAL_CURATED_RESULT),
            (
                {"removedId": None, "refused": "not_found"},
                presenting.PERSONAL_NOT_FOUND_RESULT.format(field="content"),
            ),
        ],
    )
    async def test_says_what_became_of_the_quoted_note(self, door, answer, said):
        door.answers = [ToolResult(text="ok", structured=answer)]

        assert await _call("personal-memory-change", {"content": " Maße in m. "}, act="forget") == said
        assert door.calls[0] == {
            "name": "personal-memory-change",
            "input": {"act": "forget", "body": {"content": "Maße in m."}},
        }

    async def test_an_answer_it_cannot_read_is_never_reported_as_removed(self, door):
        door.answers = [_refused(500, "INTERNAL_ERROR")]

        forgot = await _call("personal-memory-change", {"content": "Maße in m."}, act="forget")
        assert forgot == presenting.UNAVAILABLE_RESULT


class TestLength:
    LONG = "Maße in Zentimetern. " * 29

    async def test_a_note_as_long_as_the_door_takes_is_written_and_quoted_whole(self, door):
        whole = self.LONG.strip()

        await _note("project", {**_NOTE, "content": self.LONG})
        await _note("personal", {"kind": "preference", "content": self.LONG})
        await _call("personal-memory-change", {"content": self.LONG}, act="forget")

        assert len(whole) == 608
        assert [call["input"]["body"]["content"] for call in door.calls] == [whole] * 3

    async def test_a_longer_one_is_refused_instead_of_cut(self, door):
        endless = "Maße in Zentimetern. " * 100

        assert await _note("project", {**_NOTE, "content": endless}) == presenting.TOO_LONG_RESULT
        assert await _call("personal-memory-change", {"content": endless}, act="forget") == presenting.TOO_LONG_RESULT
        assert door.calls == []


async def test_no_judge_model_is_built_when_none_is_configured():
    assert await presenting.build_memory_judge(None, None) is None

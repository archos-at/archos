from __future__ import annotations

import io
import json
import urllib.error
from typing import Any

import pytest
from agent_testing.canvas import ANNOTATION
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import LIST_BODY
from agent_testing.canvas import NAME
from agent_testing.canvas import OTHER_DOCUMENT
from agent_testing.canvas import PROPOSAL
from agent_testing.canvas import PROPOSED
from agent_testing.canvas import answering

from agent.common import bff_http
from agent.common.focus_file import set_turn_intent
from agent.tools.canvas import client as canvas_client
from agent.tools.canvas.writes import CREATE_DESCRIPTION
from agent.tools.canvas.writes import create_schema
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult
from agent.turn.annotation_reply import ThreadReply
from agent.turn.annotation_reply import bind_thread_reply
from agent.turn.annotation_reply import reset_thread_reply

NOTE = "Erledigt: Die lichte Breite ist im Schnitt B-B mit 1,25 m kotiert."
MARK = {
    "id": PROPOSED,
    "documentId": DOCUMENT,
    "number": 5,
    "page": 1,
    "shape": "region",
    "x": 0.12,
    "y": 0.3,
    "w": 0.2,
    "h": 0.1,
    "kind": "defect",
    "body": "Treppenlaufbreite 1,10 m statt 1,20 m.",
    "status": "proposed",
}
UPDATED = {
    "annotation": {
        "id": ANNOTATION,
        "number": 4,
        "status": "resolved",
        "assigneeUserId": "user_anna",
        "assigneeName": "Anna Berger",
    },
    "noted": True,
}
ACTS_OFF = {"status": 403, "code": "AGENT_DIRECT_EDITS_OFF", "details": {"reason": "agent-direct-edits-off"}}

Sent = list[dict[str, Any]]


def refused(problem: dict[str, Any], text: str = "Error: refused") -> ToolResult:
    return ToolResult(text=text, is_error=True, problem={"detail": text, **problem})


@pytest.fixture
def door(monkeypatch) -> Any:
    sent: Sent = []
    answers: list[ToolResult] = []

    def fake(name: str, arguments: dict[str, Any], envelope: Any, **_: Any) -> ToolResult:
        sent.append(arguments)
        return answers.pop(0)

    monkeypatch.setattr(workspace, "call_tool_result", fake)

    def answer(*results: ToolResult) -> Sent:
        answers.extend(results)
        return sent

    return answer


@pytest.fixture(autouse=True)
def _on_the_canvas() -> None:
    set_turn_intent(file_name=NAME, document_id=DOCUMENT)


def ok(structured: dict[str, Any] | None) -> ToolResult:
    return ToolResult(text="{}", structured=structured or {"result": None})


class TestAMark:
    async def test_by_default_it_is_a_proposal_and_never_said_as_recorded(self, monkeypatch, calls, registry, door):
        answering(monkeypatch, calls, LIST_BODY)
        sent = door(ok(MARK))

        result = await workspace.run_call("annotation-create", {"body": PROPOSAL})

        assert [payload["op"] for payload, _ in calls] == ["list"]
        assert sent[0]["input"]["params"] == {"id": DOCUMENT}
        assert "Proposed: 1 annotation(s)" in result and "NOTHING has been confirmed YET" in result
        [card] = registry.snapshot()
        assert card["document"]["id"] == DOCUMENT
        assert card["items"][0]["action"] == "proposed" and card["items"][0]["annotation_id"] == PROPOSED

    async def test_one_the_person_asked_for_is_set_open_and_says_so(self, monkeypatch, calls, registry, door):
        answering(monkeypatch, calls, LIST_BODY)
        door(ok({**MARK, "status": "open"}))

        result = await workspace.run_call("annotation-create", {"body": {**PROPOSAL, "proposed": False}})

        assert "Set: 1 annotation(s)" in result and "PROPOSALS" not in result
        assert registry.snapshot()[0]["items"][0]["action"] == "created"

    async def test_a_named_document_is_resolved_before_the_door(self, monkeypatch, calls, registry, door, lookups):
        answering(monkeypatch, calls, {**LIST_BODY, "documentId": OTHER_DOCUMENT})
        sent = door(ok(MARK))

        await workspace.run_call("annotation-create", {"params": {"id": "Grundriss_OG"}, "body": PROPOSAL})

        assert calls[0][0]["documentId"] == OTHER_DOCUMENT
        assert sent[0]["input"]["params"] == {"id": OTHER_DOCUMENT}

    async def test_a_name_not_in_the_overview_goes_nowhere(self, monkeypatch, calls, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        sent = door()

        result = await workspace.run_call("annotation-create", {"params": {"id": "Lageplan"}, "body": PROPOSAL})

        assert calls == [] and sent == [] and "Not found" in result

    async def test_a_region_over_the_edge_is_refused_and_a_slight_overhang_clamped(self, monkeypatch, calls, door):
        answering(monkeypatch, calls, LIST_BODY)
        sent = door(ok(MARK))

        over = await workspace.run_call("annotation-create", {"body": {**PROPOSAL, "x": 0.9, "w": 0.5}})
        await workspace.run_call("annotation-create", {"body": {**PROPOSAL, "x": 0.9, "w": 0.11}})

        assert "beyond the page" in over
        assert sent[0]["input"]["body"]["w"] == 0.1

    async def test_a_finding_set_aside_earlier_is_said_not_raised(self, monkeypatch, calls, registry, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        held = {"reason": "set-aside-earlier", "notRaised": [{"number": 3, "page": 1, "reason": "intended"}]}
        door(refused({"status": 409, "details": held}))

        result = await workspace.run_call("annotation-create", {"body": {**PROPOSAL, "finding": "deviation"}})

        assert result.startswith("Nothing was set.") and "no. 3 on p. 1: intended" in result
        assert registry.snapshot() == []

    async def test_a_propose_only_office_says_how_to_propose_it(self, monkeypatch, calls, registry, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        door(refused(ACTS_OFF))

        result = await workspace.run_call("annotation-create", {"body": {**PROPOSAL, "proposed": False}})

        assert result.startswith("Not set") and "only propose" in result and "take it over" in result

    async def test_the_gate_of_a_confined_conversation_is_said_in_its_own_words(self, monkeypatch, calls, door):
        answering(monkeypatch, calls, LIST_BODY)
        gate = "Error: Not possible: this conversation has used content from a folder with restricted access."
        door(refused({"status": 403, "detail": "The read gate refused this read in this conversation."}, gate))

        assert await workspace.run_call("annotation-create", {"body": PROPOSAL}) == gate

    async def test_several_marks_go_in_one_batch(self, monkeypatch, calls, registry, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        sent = door(ok({"annotations": [MARK, {**MARK, "id": "m2", "number": 6}]}))

        result = await workspace.run_call(
            "issue-import", {"from": "list", "body": {"annotations": [PROPOSAL, PROPOSAL]}}
        )

        assert (sent[0]["name"], sent[0]["input"]["from"]) == ("issue-import", "list")
        assert len(sent[0]["input"]["body"]["annotations"]) == 2
        assert "Proposed: 2 annotation(s)" in result
        assert len(registry.snapshot()[0]["items"]) == 2


class TestAnUpdate:
    async def test_by_number_it_is_guarded_and_reports_before_and_after(self, monkeypatch, calls, registry, door):
        answering(monkeypatch, calls, LIST_BODY)
        sent = door(ok(UPDATED))
        change = {"status": "resolved", "assignee": "Anna Berger", "dueOn": "-", "note": NOTE}

        result = await workspace.run_call(
            "issue-change", {"act": "update", "params": {"annotationId": "#4"}, "body": change}
        )

        call = sent[0]["input"]
        assert (sent[0]["name"], call["act"]) == ("issue-change", "update")
        assert call["params"] == {"id": DOCUMENT, "annotationId": ANNOTATION}
        assert call["body"] == {**change, "dueOn": None, "expectedStatus": "open"}
        assert "no. 4" in result and "open → resolved" in result and "→ Anna Berger" in result
        [card] = registry.snapshot()
        assert card["items"][0]["action"] == "changed" and card["items"][0]["note"] == NOTE

    @pytest.mark.parametrize(
        ("body", "expected"), [({"status": "resolved"}, "`note`"), ({"note": NOTE}, "at least one change")]
    )
    async def test_a_change_without_its_note_or_without_a_change_is_refused_first(
        self, monkeypatch, calls, door, body, expected
    ) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        sent = door()

        result = await workspace.run_call(
            "issue-change", {"act": "update", "params": {"annotationId": "4"}, "body": body}
        )

        assert sent == [] and calls == [] and expected in result

    async def test_a_number_the_document_lacks_is_refused(self, monkeypatch, calls, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        sent = door()

        result = await workspace.run_call(
            "issue-change",
            {"act": "update", "params": {"annotationId": "9"}, "body": {"status": "resolved", "note": NOTE}},
        )

        assert sent == [] and "This annotation does not exist" in result

    async def test_a_change_that_moved_nothing_puts_nothing_on_the_card(self, monkeypatch, calls, registry, door):
        answering(monkeypatch, calls, LIST_BODY)
        door(ok({**UPDATED, "noted": False}))

        result = await workspace.run_call(
            "issue-change",
            {"act": "update", "params": {"annotationId": ANNOTATION}, "body": {"status": "open", "note": NOTE}},
        )

        assert "Nothing changed" in result and registry.snapshot() == []

    @pytest.mark.parametrize(
        ("problem", "expected"),
        [
            ({"status": 409, "code": "CONFLICT"}, "just changed"),
            ({"status": 404, "code": "NOT_FOUND"}, "This annotation does not exist"),
            ({"status": 422, "details": {"reason": "assignee-ambiguous"}}, "whom they mean"),
            (ACTS_OFF, "Not changed"),
        ],
    )
    async def test_each_refusal_is_a_sentence_and_lands_nothing(
        self, monkeypatch, calls, registry, door, problem, expected
    ) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        door(refused(problem))
        record = ThreadReply(annotation_id=ANNOTATION, document_id=DOCUMENT)
        token = bind_thread_reply(record)
        try:
            result = await workspace.run_call(
                "issue-change",
                {"act": "update", "params": {"annotationId": "4"}, "body": {"status": "resolved", "note": NOTE}},
            )
        finally:
            reset_thread_reply(token)

        assert expected in result and registry.snapshot() == [] and not record.answered


class TestADeleteAndAReply:
    async def test_a_delete_says_what_went_and_answers_the_thread(self, monkeypatch, calls, registry, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        sent = door(ok(None))
        record = ThreadReply(annotation_id=ANNOTATION, document_id=DOCUMENT)
        token = bind_thread_reply(record)
        try:
            result = await workspace.run_call("issue-change", {"act": "delete", "params": {"annotationId": "4"}})
        finally:
            reset_thread_reply(token)

        assert sent[0]["name"] == "issue-change" and sent[0]["input"]["act"] == "delete"
        assert "body" not in sent[0]["input"]
        assert "Deleted" in result and "no. 4" in result and "cannot be undone" in result
        assert registry.snapshot()[0]["items"] == [
            {"action": "deleted", "number": 4, "body": "Fluchtweg im 1. OG zu lang."}
        ]
        assert record.answered

    async def test_someone_elses_mark_is_refused_with_the_way_out(self, monkeypatch, calls, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        door(refused({"status": 403, "code": "FORBIDDEN"}))

        result = await workspace.run_call("issue-change", {"act": "delete", "params": {"annotationId": ANNOTATION}})

        assert "set themselves" in result and "`resolved`" in result

    async def test_a_reply_lands_in_the_thread_and_on_the_card(self, monkeypatch, calls, registry, door) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        door(ok({"id": "r_2", "annotationId": ANNOTATION, "authorKind": "agent", "body": "Passt."}))
        record = ThreadReply(annotation_id=ANNOTATION, document_id=DOCUMENT)
        token = bind_thread_reply(record)
        try:
            result = await workspace.run_call(
                "issue-comment-change", {"act": "add", "params": {"annotationId": "Nr. 4"}, "body": {"body": "Passt."}}
            )
        finally:
            reset_thread_reply(token)

        assert "annotation no. 4" in result and "(2 reply(ies) in the thread)" in result
        assert registry.snapshot()[0]["items"][0] == {
            "action": "replied",
            "annotation_id": ANNOTATION,
            "number": 4,
            "excerpt": "Passt.",
        }
        assert record.answered


class TestWhatTheModelSees:
    def test_a_mark_needs_no_document_and_sits_on_elements_instead_of_a_view(self) -> None:
        schema = {
            "type": "object",
            "properties": {
                "params": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
                "body": {
                    "type": "object",
                    "properties": {"page": {}, "body": {}, "viewpoint": {}},
                    "required": ["page", "body"],
                },
            },
            "required": ["params", "body"],
        }

        shaped = create_schema(schema)

        assert shaped["required"] == ["body"] and "required" not in shaped["properties"]["params"]
        body = shaped["properties"]["body"]
        assert "viewpoint" not in body["properties"] and "elements" in body["properties"]
        assert body["required"] == ["body"] and "Dokument or Fassung" in body["properties"]["body"]["description"]

    def test_the_description_names_only_fields_the_model_can_send(self) -> None:
        import re

        from agent.tools.workspace.pinned import PINNED

        operation = next(operation for operation in PINNED if operation.name == "annotation-create")
        shaped = create_schema(operation.model_schema())
        fields = shaped["properties"]["body"]["properties"]
        sendable = set(fields) | set(fields["shape"]["enum"])
        named = set(re.findall(r"`([a-zA-Z]+)`", CREATE_DESCRIPTION))
        text = json.dumps(shaped) + CREATE_DESCRIPTION

        assert named <= sendable, named - sendable
        assert not re.search(r"versionId|findingGroupId|mentions|viewpoint|camera|refused from anyone", text)
        assert "applies at once" in CREATE_DESCRIPTION and ":place" in CREATE_DESCRIPTION


def test_the_bff_envelope_is_read_into_the_reason() -> None:
    body = {"error": "Propose only.", "code": "AGENT_DIRECT_EDITS_OFF", "details": {"reason": "agent-direct-edits-off"}}
    exc = urllib.error.HTTPError("http://frontend/api", 403, "Forbidden", {}, io.BytesIO(json.dumps(body).encode()))

    refusal = canvas_client._refusal(
        bff_http.BffRefusedError("refused", status=exc.code, body=bff_http._error_envelope(exc))
    )

    assert (refusal.status, refusal.reason) == (403, "agent-direct-edits-off")

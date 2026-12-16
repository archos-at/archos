from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from agent_testing.canvas import ANNOTATION
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import OK_BODY
from agent_testing.canvas import ROOM_BODY
from agent_testing.canvas import answering
from jsonschema import Draft202012Validator
from jsonschema import FormatChecker

from agent.common.focus_file import set_turn_intent
from agent.tools.canvas import calls as canvas_calls
from agent.tools.canvas import presence
from agent.tools.canvas.register import run_highlight
from agent.tools.canvas.register import run_marks
from agent.tools.canvas.register import run_point
from agent.tools.canvas.register import run_room
from agent.tools.workspace import register
from agent.tools.workspace.client import ToolResult

ROOT = Path(__file__).resolve().parents[5]
ANNOTATIONS_SCHEMA = ROOT / "apps" / "workspace" / "tests" / "fixtures" / "document-annotations.schema.json"
ANNOTATION_DEFS = (
    "InternalAnnotationRequest",
    "InternalRoomResponse",
    "InternalRoomGestureResponse",
)


@pytest.fixture(scope="module")
def annotations() -> dict[str, Any]:
    return json.loads(ANNOTATIONS_SCHEMA.read_text(encoding="utf-8"))


def _validator(schema: dict[str, Any], name: str) -> Draft202012Validator:
    return Draft202012Validator({**schema["$defs"][name], "$defs": schema["$defs"]}, format_checker=FormatChecker())


@pytest.mark.parametrize("name", ANNOTATION_DEFS)
def test_the_fixture_is_where_the_contract_lives(annotations: dict[str, Any], name: str) -> None:
    assert name in annotations["$defs"]


@pytest.mark.parametrize(
    ("name", "body"),
    [
        ("InternalRoomResponse", ROOM_BODY),
        ("InternalRoomGestureResponse", OK_BODY),
    ],
)
def test_the_answers_these_tests_fake_are_the_routes_own(annotations, name, body) -> None:
    _validator(annotations, name).validate(body)


MARK_VIEW = {
    "id": ANNOTATION,
    "number": 4,
    "page": 2,
    "shape": "region",
    "x": 0.1,
    "y": 0.2,
    "w": 0.25,
    "h": 0.2,
    "points": None,
    "kind": "defect",
    "status": "open",
    "authorKind": "person",
    "body": "Fluchtweg im 1. OG zu lang.",
    "basis": "OIB-RL 2, Pkt. 5.1.1",
    "finding": None,
    "passage": {"exact": "Fluchtweg", "prefix": "", "suffix": ""},
    "alsoIn": [{"documentId": "d2", "documentName": "Schnitt.pdf", "number": 2, "page": 1, "annotationId": "a2"}],
    "assigneeName": "Anna Berger",
    "dueOn": "2026-10-20",
    "onCurrentRevision": True,
    "createdByName": "Martin Huber",
    "createdAt": "2026-10-01T08:00:00.000Z",
    "replies": [{"id": "r1", "authorKind": "person", "body": "Prüfe ich.", "createdByName": "Anna Berger"}],
    "canEdit": True,
}


@pytest.fixture
def door(monkeypatch) -> list[tuple[str, dict]]:
    asked: list[tuple[str, dict]] = []
    answers = {
        "issue-get": ToolResult(text="", structured={"annotations": [MARK_VIEW], "canAnnotate": True}),
        "document-get": ToolResult(
            text="", structured={"document": {"id": DOCUMENT, "filename": "Grundriss_EG.pdf", "projectId": "p1"}}
        ),
    }

    async def call(name, input):  # noqa: A002 - the server's own argument name
        asked.append((name, input))
        return answers[name]

    monkeypatch.setattr(register, "read_operation_result", call)
    return asked


async def test_the_marks_are_read_through_the_document_s_own_operations(door) -> None:
    listing = await canvas_calls.fetch_listing(DOCUMENT)

    assert door == [
        ("issue-get", {"view": "list", "params": {"id": DOCUMENT}}),
        ("document-get", {"params": {"id": DOCUMENT}}),
    ]
    assert listing["documentName"] == "Grundriss_EG.pdf"
    assert listing["documentShelf"] == "project" and listing["documentProjectId"] == "p1"
    [mark] = listing["annotations"]
    assert mark["box"] == pytest.approx([0.1, 0.2, 0.35, 0.4])
    assert mark["passage"] == "Fluchtweg"
    assert mark["alsoIn"] == [{"documentName": "Schnitt.pdf", "number": 2, "page": 1}]
    assert mark["replies"] == [{"authorKind": "person", "body": "Prüfe ich.", "createdByName": "Anna Berger"}]
    assert "canEdit" not in mark


async def test_a_refused_listing_is_the_sentence_the_tool_relays(monkeypatch) -> None:
    async def refused(name, input):  # noqa: A002 - the server's own argument name
        return ToolResult(text="no", is_error=True, problem={"status": 403, "detail": "no"})

    monkeypatch.setattr(register, "read_operation_result", refused)
    set_turn_intent(document_id=DOCUMENT)

    assert (await run_marks()).startswith("Not possible")


async def test_every_room_op_validates(annotations, monkeypatch, calls) -> None:
    set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
    answering(monkeypatch, calls, ROOM_BODY, OK_BODY)

    await run_room()
    await run_point(2, 0.4, 0.5, "Hier")
    await run_point(2, 0.4, 0.5)
    await run_highlight(1, 0.1, 0.2, 0.3, 0.1, "Hier: Fluchtweg 1,10 m")
    await presence.leave_canvas(presence.current_canvas_presence())

    assert [payload["op"] for payload, _ in calls] == ["room", "point", "point", "highlight", "leave"]
    for payload, _ in calls:
        _validator(annotations, "InternalAnnotationRequest").validate(payload)

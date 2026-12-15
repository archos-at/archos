from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import LIST_BODY
from agent_testing.canvas import OK_BODY
from agent_testing.canvas import ROOM_BODY
from agent_testing.canvas import answering
from jsonschema import Draft202012Validator
from jsonschema import FormatChecker

from agent.common.focus_file import set_turn_intent
from agent.tools.canvas import presence
from agent.tools.canvas.register import run_highlight
from agent.tools.canvas.register import run_marks
from agent.tools.canvas.register import run_point
from agent.tools.canvas.register import run_room

ROOT = Path(__file__).resolve().parents[5]
ANNOTATIONS_SCHEMA = ROOT / "apps" / "workspace" / "tests" / "fixtures" / "document-annotations.schema.json"
ANNOTATION_DEFS = (
    "InternalAnnotationRequest",
    "InternalAnnotationListResponse",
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
        ("InternalAnnotationListResponse", LIST_BODY),
        ("InternalRoomResponse", ROOM_BODY),
        ("InternalRoomGestureResponse", OK_BODY),
    ],
)
def test_the_answers_these_tests_fake_are_the_routes_own(annotations, name, body) -> None:
    _validator(annotations, name).validate(body)


async def test_marks_validates(annotations, monkeypatch, calls) -> None:
    answering(monkeypatch, calls, LIST_BODY)
    await run_marks()

    _validator(annotations, "InternalAnnotationRequest").validate(calls[0][0])
    assert calls[0][0]["op"] == "list"


async def test_a_named_document_validates(annotations, monkeypatch, calls, lookups) -> None:
    answering(monkeypatch, calls, LIST_BODY)
    await run_marks(document="Grundriss_OG.pdf")

    _validator(annotations, "InternalAnnotationRequest").validate(calls[0][0])
    assert "documentId" in calls[0][0]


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

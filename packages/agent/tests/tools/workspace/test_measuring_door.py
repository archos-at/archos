from __future__ import annotations

import base64
import json
from typing import Any

import pytest

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.common.action_rows import ActionRow
from agent.common.action_rows import capturing_settled_rows
from agent.common.door_operations import DOOR_OPERATIONS
from agent.common.file_access import note_unopened
from agent.common.tool_calls import call_corpus
from agent.common.tool_calls import is_search_call
from agent.common.tool_declaration import declared_member
from agent.common.tool_declaration import declared_tool
from agent.common.tool_facts import collecting_facts
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.common.turn_status import get_lane_captures
from agent.common.turn_status import record_lane_hit
from agent.knowledge.restricted_use import note_collections_read
from agent.tools import door_records
from agent.tools.bim.measurement_sources import MeasuredElement
from agent.tools.bim.measurement_sources import MeasurementSource
from agent.tools.bim.measurement_sources import begin_measurement_capture
from agent.tools.bim.measurement_sources import end_measurement_capture
from agent.tools.bim.measurement_sources import get_measurement_captures
from agent.tools.bim.measurement_sources import record_measurements
from agent.tools.execute.tool_data import ToolData
from agent.tools.execute.tool_data import keep_tool_data
from agent.tools.look.counts import HELD
from agent.tools.look.counts import RINGED
from agent.tools.workspace import register
from agent.tools.workspace.client import RECORDS_META_KEY

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import turn_of

PNG = b"\x89PNG\r\n\x1a\nplan"

MEASURED = MeasurementSource(
    headline="Lichte Raumhöhe Wohnen",
    statement="gemessen: 2.47 m (±5 mm) — aus der Geometrie",
    provenance="computed",
    value_text="2.47 m",
    tolerance_text="±5 mm",
    method="clearHeight",
    elements=(MeasuredElement(global_id="2O2Fr$t4X7Zf8NOew3FLOH", name="Wohnen", ifc_type="IfcSpace"),),
    model="haus.ifc",
)

SHAPE = {"quantity": "distance", "points": [[0.1, 0.2], [0.4, 0.2]], "value": 3.2, "unit": "m", "basis": "confirmed"}

COUNTED = {
    "document": {"id": "doc_1", "name": "EG.pdf", "shelf": "stored"},
    "count": {"page": 1, "total": 2, "unsure": 0, "rings": [{"region": [0.1, 0.1, 0.05, 0.05]}]},
    "ringed": True,
}


def _answer(content: list[dict[str, Any]], records: dict[str, Any], *, error: bool = False) -> str:
    result: dict[str, Any] = {"content": content, "_meta": {RECORDS_META_KEY: records}}
    if error:
        result["isError"] = True
    return json.dumps({"jsonrpc": "2.0", "id": 1, "result": result})


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    seen: dict[str, Any] = {}

    def _open(request: Any, timeout: float) -> _Response:
        seen["request"] = request
        return _Response(seen["answer"])

    monkeypatch.setattr(bff_http._opener, "open", _open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return seen


async def _call(name: str, **arguments: Any) -> Any:
    return await register.call_operation(name, arguments)


async def test_a_backend_read_through_the_door_hands_its_image_to_the_model(door) -> None:
    door["answer"] = _answer(
        [
            {"type": "text", "text": "Plan EG, cut at 1.2 m."},
            {"type": "image", "mimeType": "image/png", "data": base64.b64encode(PNG).decode()},
        ],
        {"reads": [{"name": "haus.ifc", "detail": "view"}]},
    )

    answer = await _call("ifc-measure", operation="view", storey="EG")

    assert isinstance(answer, list)
    text, image = answer
    assert text == {"type": "text", "text": "Plan EG, cut at 1.2 m."}
    assert image == {
        "type": "image_url",
        "image_url": {"url": "data:image/png;base64," + base64.b64encode(PNG).decode()},
    }


async def test_a_text_answer_stays_text(door) -> None:
    door["answer"] = _answer([{"type": "text", "text": "File: Lageplan.dxf\n3 parcels"}], {"result": "x"})

    assert await _call("dxf-measure", operation="overview") == "File: Lageplan.dxf\n3 parcels"


async def test_the_door_answer_carries_what_the_native_tool_noted_for_the_turn(door) -> None:
    door["answer"] = _answer(
        [{"type": "text", "text": "File: EG.pdf, page 1\nDistance 3.20 m"}],
        {
            "reads": [{"name": "EG.pdf", "detail": "distance · p.1"}],
            "read": {"status": "ok", "target": "EG.pdf", "documentId": "doc_1", "pages": "1", "measure": SHAPE},
            "counts": [COUNTED],
            "collections": ["proj_1"],
        },
    )
    registry = CardRegistry()
    card_token = set_card_registry(registry)
    lanes = begin_lane_capture()
    try:
        with capturing_settled_rows() as rows, collecting_facts() as facts:
            text = await _call("drawing-measure", operation="distance", page=1)
        hits = get_lane_captures()
    finally:
        end_lane_capture(lanes)
        reset_card_registry(card_token)

    assert text == f"File: EG.pdf, page 1\nDistance 3.20 m\n{RINGED}"
    assert [(hit["name"], hit["detail"]) for hit in hits] == [("EG.pdf", "distance · p.1")]
    [row] = rows
    assert (row["verb"], row["query"], row["status"]) == ("measure", "drawing distance p.1", "ok")
    assert (row["target"], row["document_id"], row["pages"], row["measure"]) == ("EG.pdf", "doc_1", "1", SHAPE)
    assert [held["count"]["total"] for held in registry.held(HELD)] == [2]
    assert facts.collections == ["proj_1"]


async def test_an_undecidable_answer_settles_its_row_as_the_native_tool_did(door) -> None:
    door["answer"] = _answer(
        [{"type": "text", "text": "File: Lageplan.dxf\nundecidable: no parcel 12/3"}],
        {"read": {"status": "error"}},
    )

    with capturing_settled_rows() as rows:
        await _call("dxf-measure", operation="parcel", parcel="12/3")

    [row] = rows
    assert (row["verb"], row["query"], row["status"]) == ("model", "dxf parcel 12/3", "error")


async def test_a_refusal_is_the_doors_text_and_a_failed_row(door) -> None:
    door["answer"] = _answer([{"type": "text", "text": "Not found"}], {"problem": {"status": 404}}, error=True)

    with capturing_settled_rows() as rows:
        text = await _call("ifc-measure", operation="briefing")

    assert text == "Error: Not found"
    assert rows[0]["status"] == "error"


async def test_what_the_engine_noted_in_the_backend_is_what_the_client_replays() -> None:
    lanes, measurements = begin_lane_capture(), begin_measurement_capture()
    try:
        with door_records.recording_door_records() as recorded:
            record_lane_hit("haus.ifc", detail="measure · clearHeight")
            record_measurements([MEASURED])
            note_collections_read(["proj_1"])
            note_unopened("Statik.pdf", "held")
            assert (
                await keep_tool_data(
                    ToolData(tool="ifc_measure", operation="survey", about="Messwerte", content={"rows": 1})
                )
                == ""
            )
            ActionRow("model", query="measure clearHeight").finish("ok", counts={"hits": 1})
            records = recorded.records()
        assert get_lane_captures() == [] and get_measurement_captures() == []
    finally:
        end_measurement_capture(measurements)
        end_lane_capture(lanes)

    assert records["reads"] == [{"name": "haus.ifc", "detail": "measure · clearHeight"}]
    assert records["read"] == {"status": "ok", "counts": {"hits": 1}}
    assert records["data"]["content"] == {"rows": 1}
    assert records["collections"] == ["proj_1"]
    json.dumps(records)

    measurements = begin_measurement_capture()
    try:
        with collecting_facts() as facts:
            replayed = await door_records.replay("gemessen", json.loads(json.dumps(records)))
        assert facts.file_access == [("Statik.pdf", "held")]
        assert get_measurement_captures() == [MEASURED]
    finally:
        end_measurement_capture(measurements)
    assert (replayed.status, replayed.hits) == ("ok", 1)


def test_the_person_sees_the_measuring_steps_and_the_look_as_before() -> None:
    look = DOOR_OPERATIONS["document-look"]
    assert declared_tool("look") is None and declared_member("look") is None, "look is the door's document-look now"
    assert (look.status, look.step) == ("status.action.look", "drawing")
    for operation, corpus in (("ifc-measure", "ifc"), ("dxf-measure", "documents"), ("drawing-measure", "documents")):
        member = DOOR_OPERATIONS[operation]
        assert declared_tool(member.name) is None and declared_member(member.name) is None, operation
        assert (member.status, member.step) == (None, "measure"), operation
        door_call = {"name": "call_operation", "args": {"name": operation, "input": {}}}
        assert is_search_call(door_call) and call_corpus(member.name, {}) == corpus


async def test_a_page_of_the_offices_server_is_noted_as_seen_only_when_its_picture_came(door) -> None:
    scan = "/server/2023_014/Scan_20261218_0807.pdf"
    said = {"type": "text", "text": "Page 1 of 1."}
    picture = {"type": "image", "mimeType": "image/jpeg", "data": base64.b64encode(b"jpeg").decode()}
    seen = []
    for content in ([said, picture], [{"type": "text", "text": "No look is left this turn."}]):
        door["answer"] = _answer(content, {})
        with collecting_facts() as facts:
            await _call("document-look", document=scan, page=1)
        seen.append(facts.looked_at)

    assert seen == [[f"{scan}, page 1 -> Page 1 of 1."], []]


async def test_a_look_through_the_door_shows_its_image_and_holds_its_look_card(door) -> None:
    from agent.common.image_view_budget import begin_image_view_budget
    from agent.common.image_view_budget import end_image_view_budget
    from agent.common.image_view_budget import get_image_view_budget
    from agent.tools.look.cards import HELD as LOOK_HELD

    look = {
        "document": {"id": "doc_1", "name": "EG.pdf", "shelf": "stored"},
        "item": {"origin": "look", "page": 2, "frame": "page", "scope": "region", "region": [0.1, 0.2, 0.3, 0.3]},
        "read": "",
        "shown": True,
    }
    door["answer"] = _answer(
        [
            {"type": "text", "text": "Region of EG.pdf, page 2. 4 looks left this turn."},
            {"type": "image", "mimeType": "image/jpeg", "data": base64.b64encode(b"jpeg").decode()},
        ],
        {"looks": [look], "read": {"status": "ok", "target": "EG.pdf", "documentId": "doc_1", "pages": "2"}},
    )
    registry = CardRegistry()
    card_token, budget_token = set_card_registry(registry), begin_image_view_budget()
    try:
        with capturing_settled_rows() as rows:
            answer = await _call("document-look", document="EG.pdf", page=2, region=[0.1, 0.2, 0.3, 0.3])
        regions = get_image_view_budget().regions_viewed
    finally:
        end_image_view_budget(budget_token)
        reset_card_registry(card_token)

    assert isinstance(answer, list) and answer[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    assert [held["item"]["page"] for held in registry.held(LOOK_HELD)] == [2]
    assert regions == 1
    [row] = rows
    assert (row["verb"], row["target"], row["pages"], row["status"]) == ("look", "EG.pdf", "2", "ok")

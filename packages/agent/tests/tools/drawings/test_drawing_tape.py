from __future__ import annotations

import re
from typing import Any

import pytest
from knowledge_layer_testing.drawing_sheets import FloorSheet
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common import turn_file_kinds
from agent.tools.drawings import measure_register
from agent.tools.drawings import sheet_source
from agent.tools.drawings import tape
from agent.tools.drawings.tape import TapeRequest
from agent.tools.look.resolve import Resolved

COLLECTION = "project_p1"
FILE = "floor.pdf"
FLOOR = FloorSheet()
PDF = build_sheet_pdf([FLOOR.page])
CORNERS = [FLOOR.share(0.0, 0.0), FLOOR.share(4.0, 0.0), FLOOR.share(4.0, 3.0)]


class _Store:
    def head_object(self, Bucket: str, Key: str) -> dict[str, Any]:  # noqa: N803 - boto3's own names
        return {"ContentLength": len(PDF)}

    def get_object(self, Bucket: str, Key: str) -> dict[str, Any]:  # noqa: N803 - boto3's own names
        class _Body:
            def read(self, amount: int = -1) -> bytes:
                return PDF if amount < 0 else PDF[:amount]

        return {"Body": _Body()}


@pytest.fixture
def looked_up(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    sheet_source.clear_cache()
    calls: list[dict[str, Any]] = []

    async def no_licence(_resolved: Any) -> None:
        return None

    def get_json(path: str, **kwargs: Any) -> dict[str, Any]:
        calls.append({"path": path, **kwargs})
        return {"storageKey": f"org/v1/{kwargs['query']['filename']}", "documentId": "doc-1", "versionId": "ver-1"}

    monkeypatch.setattr(sheet_source, "licence_of", no_licence)
    monkeypatch.setattr(sheet_source.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    monkeypatch.setattr(sheet_source.bff_http, "get_json", get_json)
    monkeypatch.setattr(sheet_source.seaweed_s3, "s3_client", lambda: _Store())
    monkeypatch.setattr(sheet_source.seaweed_s3, "default_bucket", lambda: "bucket")
    yield calls
    sheet_source.clear_cache()


def _request(operation: str, points: list[Any], what: str | None = None) -> TapeRequest:
    return TapeRequest(file_name=FILE, collection=COLLECTION, page=1, operation=operation, points=points, what=what)


async def _loaded() -> sheet_source.LoadedSheet:
    loaded = await sheet_source.load_resolved_sheet(Resolved(FILE, COLLECTION), 1)
    assert not isinstance(loaded, str), loaded
    return loaded


_NUMBER = r"(-?\d+\.\d{3}) m"


@pytest.mark.parametrize(("operation", "points"), [("distance", CORNERS[:2]), ("path", CORNERS), ("area", CORNERS)])
async def test_the_data_and_the_text_of_one_call_carry_the_same_value_and_provenance_and_the_tapes_interval_sits_inside(
    looked_up: list[dict[str, Any]], operation: str, points: list[Any]
) -> None:
    loaded = await _loaded()
    request = _request(operation, points)

    data = tape.measured(loaded, request)["measurement"]
    text, answered, _ = measure_register.answer(loaded, tape.arguments_of(request))

    assert answered
    value, low, high = re.search(rf"{operation}: {_NUMBER}²? \(interval {_NUMBER}²? to {_NUMBER}²?\)", text).groups()
    assert f"{data['value']:.3f}" == value
    assert float(low) - 1e-3 <= data["low"] <= data["value"] <= data["high"] <= float(high) + 1e-3
    assert f"Provenance: {data['provenance']} " in text
    assert f"Scale: 1:{data['scaleRatio']:.4g} ({data['scaleState']};" in text
    assert data["unit"] == ("m2" if operation == "area" else "m")
    assert data["low"] <= data["value"] <= data["high"]
    assert data["verdict"] is None and data["reasons"] == []


async def test_an_area_states_its_outline_and_a_distance_does_not(looked_up: list[dict[str, Any]]) -> None:
    loaded = await _loaded()

    area = tape.measured(loaded, _request("area", CORNERS))["measurement"]
    line = tape.measured(loaded, _request("distance", CORNERS[:2]))["measurement"]

    assert area["perimeter"] is not None and area["perimeter"] > 0
    assert line["perimeter"] is None


async def test_a_refusal_is_the_engines_reason_and_remedy_as_the_text_states_them(looked_up) -> None:
    loaded = await _loaded()
    request = _request("distance", [CORNERS[0], CORNERS[0]])

    data = tape.measured(loaded, request)["noNumber"]
    text, answered, _ = measure_register.answer(loaded, tape.arguments_of(request))

    assert not answered
    assert f"No number: {data['reason']}." in text and f"Remedy: {data['remedy']}." in text


async def test_points_placed_off_any_linework_are_measured_as_placed_while_the_agent_still_snaps(looked_up) -> None:
    loaded = await _loaded()
    request = _request("distance", [FLOOR.share(1.3, 1.1), FLOOR.share(2.7, 1.1)])

    data = tape.measured(loaded, request)["measurement"]
    text, answered, _ = measure_register.answer(loaded, tape.arguments_of(request))

    assert data["value"] > 0 and data["low"] <= data["value"] <= data["high"]
    assert not answered and "none_in_reach" not in text


async def test_a_snap_says_where_each_point_lands_or_that_nothing_is_in_reach(looked_up) -> None:
    loaded = await _loaded()
    near = [CORNERS[0][0] + 0.0005, CORNERS[0][1] + 0.0005]

    found = tape.snapped(loaded, _request("snap", [near, [0.95, 0.95]]))["snap"]

    assert found[0]["snapped"] == pytest.approx(CORNERS[0], abs=2e-5) and found[0]["code"] is None
    assert found[0]["movedPt"] > 0
    assert found[1]["snapped"] is None and found[1]["code"] == "none_in_reach" and found[1]["candidates"] == []


async def test_a_refusal_carries_a_code_the_interface_words_and_the_text_a_model_reads_is_unchanged(looked_up) -> None:
    loaded = await _loaded()
    nowhere = _request("distance", [CORNERS[0], CORNERS[0]])
    bow_tie = _request("area", [FLOOR.share(0, 0), FLOOR.share(4, 3), FLOOR.share(4, 0), FLOOR.share(0, 3)])

    assert tape.measured(loaded, nowhere)["noNumber"]["code"] == "other"
    assert tape.measured(loaded, bow_tie)["noNumber"]["code"] == "not_an_area"
    text, *_ = measure_register.answer(loaded, tape.arguments_of(nowhere))
    assert "cause" not in text


@pytest.mark.parametrize(
    ("cause", "scan", "code"),
    [
        ("uncalibrated", False, "uncalibrated"),
        ("uncalibrated", True, "scan"),
        ("none_in_reach", True, "scan"),
        ("several_in_reach", True, "several_in_reach"),
        ("two_regions", False, "two_regions"),
        ("too_flat", False, "too_flat"),
        ("too_dense", False, "too_dense"),
        ("no_room", False, "no_room"),
        ("no_symbol", False, "no_symbol"),
        ("other", False, "other"),
    ],
)
def test_the_code_is_the_engines_cause_and_a_page_without_linework_reads_as_a_scan(cause, scan, code) -> None:
    from agent.drawings.sheet_answers import NoNumber

    refused = NoNumber("the engine's reason", "the engine's remedy", 1, cause=cause)

    assert tape.structured(refused, scan)["noNumber"] == {
        "code": code,
        "reason": "the engine's reason",
        "remedy": "the engine's remedy",
        "scaleState": None,
        "candidates": [],
    }


def test_every_refusal_of_the_engine_states_a_known_cause() -> None:
    from agent.drawings import sheet_answers

    assert set(sheet_answers.CAUSE_OF_UNSNAPPED.values()) <= set(sheet_answers.CAUSES)
    assert sheet_answers.NoNumber("r", "m", 1).cause == "other"


async def test_a_distance_takes_exactly_two_points(looked_up) -> None:
    loaded = await _loaded()

    assert "noNumber" in tape.measured(loaded, _request("distance", CORNERS))


@pytest.mark.parametrize("kinds", [None, frozenset(), frozenset({"ifc"})])
async def test_a_call_the_bff_stated_no_pdf_for_is_refused_and_reads_nothing(looked_up, kinds) -> None:
    turn_file_kinds.set_stated(kinds)

    assert await tape.run_tape(_request("distance", CORNERS[:2])) == {"refused": "not_enabled"}
    assert looked_up == []


async def test_a_stated_pdf_is_measured_through_the_scoped_lookup_and_the_statement_does_not_outlive_the_call(
    looked_up,
) -> None:
    with turn_file_kinds.stating(frozenset({"pdf"})):
        answer = await tape.run_tape(_request("distance", CORNERS[:2]))

    assert answer["measurement"]["value"] == pytest.approx(4.0, abs=0.05)
    assert looked_up[0]["query"] == {"collection": COLLECTION, "filename": FILE, "calibrationsPage": 1}
    assert looked_up[0]["headers"]  # the turn's envelope, echoed
    assert not turn_file_kinds.turn_states("pdf")


async def test_a_file_that_cannot_be_read_is_a_refusal_with_its_sentence(looked_up) -> None:
    request = TapeRequest(file_name="site.dxf", collection=COLLECTION, operation="snap", points=[[0.5, 0.5]])
    with turn_file_kinds.stating(frozenset({"pdf"})):
        answer = await tape.run_tape(request)

    assert "is no PDF" in answer["noNumber"]["reason"]


@pytest.mark.parametrize("points", [[], [[1.2, 0.5]], [[0.5]], [[0.1, 0.1]] * 61])
def test_points_are_bounded_pairs(points) -> None:
    with pytest.raises(ValueError):
        _request("path", points)


async def test_a_drawing_the_bff_names_by_id_is_read_by_that_id(looked_up) -> None:
    document_id = "bbbbbbbb-0000-4000-8000-00000000000b"
    request = TapeRequest(
        file_name=FILE, collection=COLLECTION, document_id=document_id, page=1, operation="distance", points=CORNERS[:2]
    )

    with turn_file_kinds.stating(frozenset({"pdf"})):
        await tape.run_tape(request)

    assert looked_up[0]["query"]["documentId"] == document_id


async def test_a_room_is_one_point_and_answers_its_outline_as_the_points_a_kept_polygon_takes(looked_up) -> None:
    loaded = await _loaded()
    request = _request("room", [FLOOR.share(2.0, 1.0)])

    data = tape.measured(loaded, request)["measurement"]
    text, answered, measured = measure_register.answer(loaded, tape.arguments_of(request))

    assert answered and f"area: {data['value']:.3f} m²" in text
    assert data["value"] == pytest.approx(12.0, abs=1e-3) and data["unit"] == "m2"
    assert len(data["points"]) == 4 and data["room"] == ["Wohnen"]
    assert data["printedCheck"] == {"text": "12,00 m2", "agrees": True}
    assert data["judgements"] == []
    assert measure_register.shape_of(measured).quantity == "area"


async def test_a_count_takes_two_corners_and_answers_the_example_apart_from_the_others(looked_up) -> None:
    loaded = await _loaded()

    found = tape.measured(loaded, _request("count", [FLOOR.share(7.4, 1.9), FLOOR.share(5.9, 0.7)]))["count"]

    assert found["total"] == 0 and found["boxes"] == [] and found["withExample"] == 1 and len(found["example"]) == 4


@pytest.mark.parametrize(("operation", "points"), [("room", 2), ("count", 4)])
async def test_a_room_takes_one_point_and_a_count_at_most_three(looked_up, operation, points) -> None:
    loaded = await _loaded()

    assert "noNumber" in tape.measured(loaded, _request(operation, CORNERS[:1] * points))


async def test_a_count_from_one_point_counts_the_symbol_pointed_at_on_the_whole_page(looked_up) -> None:
    loaded = await _loaded()

    found = tape.measured(loaded, _request("count", CORNERS[:1]))["count"]

    assert found["within"] == [0.0, 0.0, 1.0, 1.0] and len(found["example"]) == 4
    assert found["unsure"] == [] and found["read"] is False and found["lookedFor"] is None


async def test_a_count_in_words_without_the_model_says_it_could_not_look_and_never_shows_zero(looked_up) -> None:
    loaded = await _loaded()

    answer = tape.measured(loaded, _request("count", [], what="doors"))

    assert "count" not in answer
    assert "could not be looked at just now" in answer["noNumber"]["reason"]
    assert "not a count of zero" in answer["noNumber"]["reason"]


async def test_rooms_detected_takes_no_point_and_answers_every_room_as_the_text_states_it(looked_up) -> None:
    loaded = await _loaded()
    request = _request("rooms_detected", [])

    data = tape.measured(loaded, request)["rooms"]
    text, answered, measured = measure_register.answer(loaded, tape.arguments_of(request))

    assert answered and measured is None
    assert len(data["rooms"]) == 4 and f"rooms_detected: {len(data['rooms'])} room(s) on page 1" in text
    living = next(room for room in data["rooms"] if room["stamp"] == ["Wohnen"])
    assert living["printedArea"] == "12,00 m2" and living["measurement"]["printedCheck"]["agrees"] is True
    assert f"{living['measurement']['value']:.3f} m²" in text
    assert all(len(room["points"]) >= 4 and len(room["labelAt"]) == 2 for room in data["rooms"])
    assert data["scales"][0]["ratio"] == pytest.approx(100, rel=1e-3) and data["capped"] is False


def test_only_rooms_detected_goes_without_points() -> None:
    assert _request("rooms_detected", []).points == []
    with pytest.raises(ValueError):
        _request("snap", [])

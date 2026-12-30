from __future__ import annotations

from typing import Any

import pytest
from agent_testing.cadastre import bev_partial_dxf
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import StandIn
from agent_testing.file_service import stand_in_file_service

from agent.common import bff_http
from agent.common.bff_http import SignedEnvelope
from agent.common.stored_file import DOCUMENT_FILE_PATH
from agent.common.tool_facts import collecting_facts
from agent.tools.door_records import recording_door_records
from agent.tools.drawings import register
from agent.tools.drawings import source
from agent.tools.drawings.register import DxfMeasureInput
from agent.tools.look.resolve import Resolved

COLLECTION = "project_p1_restricted_f1"
FILE = "Katasterauszug.dxf"


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> StandIn:
    source.clear_cache()
    store = stand_in_file_service(monkeypatch)
    store.hold(data=bev_partial_dxf(), media="image/vnd.dxf")
    looked_up: list[dict[str, Any]] = []

    async def resolve(document: str) -> Resolved | str:
        if document == "missing.dxf":
            return "Not found: 'missing.dxf'."
        return Resolved(document or FILE, COLLECTION, signed=None)

    def get_json(path: str, **kwargs: Any) -> dict[str, Any]:
        looked_up.append({"path": path, **kwargs})
        if kwargs["query"]["filename"] == "foreign.dxf":
            raise bff_http.BffRefusedError("refused", status=403, body={})
        return {"fileId": FILE_ID}

    monkeypatch.setattr(source, "resolve_document", resolve)
    monkeypatch.setattr(source.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    monkeypatch.setattr(bff_http, "get_json", get_json)
    store.looked_up = looked_up  # type: ignore[attr-defined]
    yield store
    source.clear_cache()


async def _run(**arguments: Any) -> str:
    return await register.run_dxf_measure(DxfMeasureInput(**arguments))


async def test_an_answer_names_the_file_and_measures_it(store: StandIn) -> None:
    text = await _run(operation="parcel", document=FILE, parcel="123/4")
    assert text.startswith(f"File: {FILE}\n")
    assert "area 800.0 m²" in text


async def test_the_lookup_echoes_the_turns_envelope_and_names_the_collection(store: StandIn) -> None:
    await _run(operation="overview")
    (call,) = store.looked_up  # type: ignore[attr-defined]
    assert call["path"] == DOCUMENT_FILE_PATH
    assert call["query"] == {"collection": COLLECTION, "filename": FILE}
    assert call["headers"] == SignedEnvelope("ctx", "sig").headers()


async def test_a_read_reports_its_collection_so_a_restricted_folder_is_admitted(store: StandIn) -> None:
    with collecting_facts() as facts:
        await _run(operation="overview")
    assert facts.collections == [COLLECTION]


async def test_a_refused_file_reports_nothing_and_reads_no_bytes(store: StandIn) -> None:
    with collecting_facts() as facts:
        text = await _run(operation="overview", document="foreign.dxf")
    assert text == "'foreign.dxf' is not a file this conversation may read."
    assert facts.collections == []
    assert store.reads == 0


async def test_the_second_question_about_a_file_reads_no_bytes_but_still_asks_the_bff(store: StandIn) -> None:
    await _run(operation="overview")
    await _run(operation="parcel", parcel="124")
    assert store.reads == 1
    assert len(store.looked_up) == 2  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    ("document", "expected"),
    [
        ("missing.dxf", "Not found: 'missing.dxf'."),
        ("Grundriss.pdf", "'Grundriss.pdf' is no DXF."),
    ],
)
async def test_what_is_not_a_project_dxf_is_one_sentence(store: StandIn, document: str, expected: str) -> None:
    assert (await _run(operation="overview", document=document)).startswith(expected)


async def test_an_oversized_drawing_is_refused_before_it_is_read(store: StandIn) -> None:
    store.files[FILE_ID].stated_size = source.MAX_DXF_BYTES + 1
    assert "larger than 150 MB" in await _run(operation="overview")


async def test_a_distance_needs_two_things(store: StandIn) -> None:
    text = await _run(operation="distance", between=["123/4"])
    assert "Undecidable: 'distance' needs two things." in text


async def test_an_answer_is_evidence_for_the_answer_check_and_a_refusal_is_none(store: StandIn) -> None:
    with collecting_facts() as answered:
        text = await _run(operation="parcel", document=FILE, parcel="123/4")
    with collecting_facts() as refused:
        await _run(operation="overview", document="missing.dxf")

    assert answered.evidence == text.strip()
    assert refused.evidence == ""


async def test_a_run_without_an_envelope_reads_nothing(store: StandIn, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(source.project_context, "get_request_envelope_from_context", lambda: (None, None))
    assert await _run(operation="overview") == source.NO_ENVELOPE
    assert store.looked_up == [] and store.reads == 0  # type: ignore[attr-defined]


async def test_a_store_that_states_no_length_is_still_bounded(store: StandIn, monkeypatch: pytest.MonkeyPatch) -> None:
    store.hold(data=b"0" * 64, states_no_length=True)
    monkeypatch.setattr(source, "MAX_DXF_BYTES", 32)
    assert "larger than 150 MB" in await _run(operation="overview")


async def test_parallel_calls_on_one_file_parse_it_once(store: StandIn, monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    parsed: list[int] = []
    real = source.build_site
    monkeypatch.setattr(source, "build_site", lambda *a: parsed.append(1) or real(*a))
    await asyncio.gather(*(_run(operation="overview") for _ in range(4)))
    assert parsed == [1]
    assert store.reads == 1


DRAFT = "bbbbbbbb-0000-4000-8000-00000000000b"


async def test_a_drawing_that_cannot_be_parsed_leaves_no_lock_behind(
    store: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_args: Any) -> Any:
        raise source.UnreadableDrawingError("not a drawing")

    monkeypatch.setattr(source, "read_dxf", broken)

    with collecting_facts() as facts:
        assert "could not be read as DXF" in await _run(operation="overview")
    assert source._PARSING == {}
    assert facts.file_access == [(FILE, "unread")]


async def test_a_resolved_document_is_located_by_its_id_beside_its_name(
    store: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    from agent.tools.canvas.target import Target

    async def resolve(document: str) -> Resolved:
        return Resolved(FILE, COLLECTION, Target(DRAFT, FILE, COLLECTION))

    monkeypatch.setattr(source, "resolve_document", resolve)

    await _run(operation="overview")

    (call,) = store.looked_up  # type: ignore[attr-defined]
    assert call["query"] == {"collection": COLLECTION, "filename": FILE, "documentId": DRAFT}


async def test_a_name_the_bff_finds_twice_is_a_question_not_the_newest_file(
    store: StandIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    def ambiguous(path: str, **kwargs: Any) -> dict[str, Any]:
        raise bff_http.BffRefusedError("refused", status=409, body={"details": {"reason": "ambiguous_name"}})

    monkeypatch.setattr(bff_http, "get_json", ambiguous)

    text = await _run(operation="overview")

    assert text.startswith(f"Ambiguous: more than one document here is called '{FILE}'") and store.reads == 0


async def test_the_drawing_is_read_from_the_file_service_as_the_turns_office(store: StandIn) -> None:
    await _run(operation="overview")

    (asked,) = store.asked
    assert (asked.route, asked.path) == ("GET /v1/files/{id}/bytes", f"/v1/files/{FILE_ID}/bytes")
    assert asked.organization == "org_stand_in"
    assert store.off_contract == []


async def test_an_answer_hands_the_door_the_plan_a_view_draws_and_a_refusal_none(store: StandIn) -> None:
    with recording_door_records() as recorded:
        await _run(operation="buildable", parcel="123/4", setback_m=3)
        assert recorded.records()["plan"]["buildable"]["areaM2"] == 476.0
    with recording_door_records() as recorded:
        await _run(operation="parcel", parcel="999")
        assert "plan" not in recorded.records()

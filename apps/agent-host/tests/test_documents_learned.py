from __future__ import annotations

import asyncio
import copy
import json
from datetime import UTC
from datetime import datetime
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient
from knowledge_layer_testing import vector_store as qdrant_testing

from agent.knowledge import dossier
from agent.knowledge import learned_revisions
from agent.knowledge.document_classification import DISCIPLINE_TAGS
from agent.knowledge.document_classification import DOCUMENT_TYPE_TAGS
from agent.knowledge.document_metadata_store import DocumentMetadataStore
from agent.knowledge.factory import configure_summary_db
from agent.knowledge.factory import get_available_documents
from agent.knowledge.factory import set_document_tags_by_person
from agent_host.routes.documents_learned import LEARNED_PATH
from agent_host.routes.documents_learned import add_documents_learned_routes

REPOSITORY = Path(__file__).resolve().parents[3]
FIXTURE = REPOSITORY / "apps/workspace/tests/fixtures/files-changed.json"
CONTRACT = REPOSITORY / "apps/files/openapi.json"
COMPOSE = REPOSITORY / "deploy/compose/docker-compose.yaml"
TOKEN = {"x-internal-token": "s3cr3t"}
SCOPE = "proj_one"
NAME = "plan.pdf"
UNDERSTOOD = {
    "facts": {
        "document_type": "fire_safety_concept",
        "document_class": None,
        "tag": "Gutachten",
        "disciplines": ["Brandschutz"],
        "topics": ["Fluchtwege"],
        "summary": "Brandschutzkonzept für das Wohnhaus.",
        "title": "Brandschutzkonzept",
        "parties": [{"role": "architect", "name": "Büro Muster"}],
        "dates": [{"kind": "issued", "date": "2026-03-04", "quote": "Wien, 4. März 2026"}],
        "place": {"address": "Hauptstraße 1", "municipality": "Wien", "state": None},
        "facts": [{"key": "building_class", "value": "3", "unit": None, "page": 2, "quote": "Gebäudeklasse 3"}],
    },
    "answered": {"facts": 1, "dates": 1, "parties": 1},
    "dropped": {"facts": 0, "dates": 0, "parties": 0, "place_fields": 0, "facts_found_on_another_page": 0},
}
SHEET = {
    "document_number": "EP-05",
    "revision": "Index C",
    "revision_date": "04.03.2026",
    "scale": "1:100",
    "title": "Grundriss EG",
    "page": 1,
}


def fixture() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def by_state(body: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    found: dict[str, list[dict[str, Any]]] = {}
    for document in body["documents"]:
        found.setdefault(document["state"], []).append(document)
    return found


@pytest.fixture
def rows(tmp_path: Path, monkeypatch, qdrant_store):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "s3cr3t")
    monkeypatch.setenv("APP_ENV", "production")
    db_url = f"sqlite:///{tmp_path / 'learned.db'}"
    DocumentMetadataStore._tables_initialized.discard(db_url)
    configure_summary_db(db_url)
    yield DocumentMetadataStore(db_url)
    with DocumentMetadataStore._cache_lock:
        for cache in (DocumentMetadataStore._sync_engine_cache, DocumentMetadataStore._async_engine_cache):
            engine = cache.pop(db_url, (None, None))[0]
            if engine is not None:
                disposed = engine.dispose()
                if asyncio.iscoroutine(disposed):
                    asyncio.run(disposed)


@pytest.fixture(autouse=True)
def steps(monkeypatch) -> list[Any]:
    from knowledge_layer import after_read

    started: list[Any] = []
    monkeypatch.setattr(after_read, "start", started.append)
    return started


def passages(document_id: str, *texts: str, scope: str = SCOPE, name: str = NAME) -> None:
    records = [
        qdrant_testing.record(text, name, page_label=str(page), reading_order=page)
        for page, text in enumerate(texts, start=1)
    ]
    qdrant_testing.write(scope, records, {"document_id": document_id})


async def push(body: dict[str, Any], headers: dict[str, str] | None = TOKEN):
    app = FastAPI()
    router = APIRouter()
    add_documents_learned_routes(router)
    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(LEARNED_PATH, json=body, headers=headers or {})


def stored(scope: str = SCOPE) -> dict[str, Any]:
    return {row.document_id: row for row in get_available_documents(scope)}


async def test_the_fixture_fills_the_rows_two_readers_read(rows):
    body = fixture()
    states = by_state(body)
    with_coverage, released = states["searchable"]
    unread = [states["kept"][0], states["held"][0], states["failed"][0], states["forgotten"][0]]
    unsettled = [states["queued"][0], states["reading"][0], states["waiting"][0]]
    passages(with_coverage["id"], "Der Plan EP-05 zeigt das Erdgeschoss.", "Es gilt die ÖNORM B 1800.")
    passages(released["id"], "Freigegebener Lageplan des Grundstücks.")
    for document in (*unread, *unsettled):
        rows.register(SCOPE, NAME, "An earlier reading.", ["Grundriss"], document_id=document["id"])

    response = await push(body)

    assert response.status_code == 200
    assert response.json() == {"written": 2, "removed": 6, "unsettled": 4}
    read = stored()
    assert set(read) == {with_coverage["id"], released["id"], *(document["id"] for document in unsettled)}
    row = read[with_coverage["id"]]
    assert row.file_name == NAME
    assert row.summary == "Der Plan EP-05 zeigt das Erdgeschoss. Es gilt die ÖNORM B 1800."
    assert row.page_count == 3
    assert row.folder_path == "plans/ground floor"
    assert row.coverage == {
        "pages": 3,
        "text": 2,
        "transcribed": 0,
        "drawings": 1,
        "drawings_read": 1,
        "not_read": 0,
        "reasons": {},
    }
    assert {(reference["kind"], reference["pages"][0]) for reference in row.doc_references} == {
        ("plan", 1),
        ("norm", 2),
    }
    assert read[released["id"]].coverage is None
    assert read[unsettled[0]["id"]].summary == "An earlier reading."


async def test_the_same_push_a_second_time_writes_nothing(rows):
    body = fixture()
    kept = by_state(body)["searchable"][0]
    passages(kept["id"], "Der Plan zeigt das Erdgeschoss.")
    await push(body)
    set_document_tags_by_person(SCOPE, NAME, ["Schnitt"], document_id=kept["id"])
    before = stored()

    response = await push(body)

    assert response.json() == {"stale": 12}
    assert stored() == before


async def test_an_older_revision_after_a_newer_one_is_dropped(rows):
    searchable = by_state(fixture())["searchable"][0]
    failed = {**by_state(fixture())["failed"][0], "id": searchable["id"], "revision": searchable["revision"] + 1}
    passages(searchable["id"], "Der Plan zeigt das Erdgeschoss.")

    newer = await push({"documents": [failed]})
    older = await push({"documents": [searchable]})

    assert newer.json() == {"removed": 1}
    assert older.json() == {"stale": 1}
    assert stored() == {}


async def test_a_document_the_service_is_reading_is_in_flight_until_it_settles(rows):
    states = by_state(fixture())
    now = datetime.now(UTC)
    moments = [(now - timedelta(seconds=30 - step)).isoformat() for step in range(3)]
    queued = {**states["queued"][0], "id": "d-new", "name": "new.pdf", "revision": 1, "changed": moments[0]}
    queued["searchable_passages"] = 0
    reading = {**states["reading"][0], "id": "d-new", "name": "new.pdf", "revision": 2, "changed": moments[1]}
    reading["searchable_passages"] = 0
    elsewhere = {**queued, "id": "d-else", "scope": "proj_other", "name": "else.pdf"}
    long_ago = {**queued, "id": "d-old", "name": "old.pdf", "changed": (now - timedelta(hours=2)).isoformat()}

    await push({"documents": [queued, elsewhere, long_ago]})
    assert learned_revisions.in_flight_files([SCOPE, "proj_other"]) == {SCOPE: ["new.pdf"], "proj_other": ["else.pdf"]}
    await push({"documents": [reading]})
    await push({"documents": [queued]})
    assert learned_revisions.in_flight_files([SCOPE]) == {SCOPE: ["new.pdf"]}

    passages("d-new", "Der Plan zeigt das Erdgeschoss.", name="new.pdf")
    searchable = {**states["searchable"][0], "id": "d-new", "name": "new.pdf", "revision": 3, "changed": moments[2]}
    await push({"documents": [searchable]})

    assert learned_revisions.in_flight_files([SCOPE]) == {}
    assert learned_revisions.in_flight_files([]) == {}


async def test_a_document_found_while_it_is_read_is_waited_for_no_longer(rows):
    reading = {**by_state(fixture())["reading"][0], "id": "d-found", "name": "found.pdf", "revision": 2}
    reading["changed"] = datetime.now(UTC).isoformat()

    await push({"documents": [{**reading, "searchable_passages": 0}]})
    assert learned_revisions.in_flight_files([SCOPE]) == {SCOPE: ["found.pdf"]}
    await push({"documents": [{**reading, "revision": 3, "searchable_passages": 12}]})

    assert learned_revisions.in_flight_files([SCOPE]) == {}
    assert learned_revisions.findable_files([SCOPE]) == {SCOPE: ["found.pdf"]}


async def test_a_document_declared_anew_counts_from_one_again(rows):
    searchable = by_state(fixture())["searchable"][0]
    passages(searchable["id"], "Der Plan zeigt das Erdgeschoss.")
    await push({"documents": [{**by_state(fixture())["failed"][0], "id": searchable["id"]}]})
    anew = {**searchable, "revision": 1, "changed": "2026-12-08T10:00:00Z"}

    response = await push({"documents": [anew]})

    assert response.json() == {"written": 1}
    assert set(stored()) == {searchable["id"]}


async def test_what_the_service_understood_becomes_the_reading(rows):
    document = copy.deepcopy(by_state(fixture())["searchable"][0])
    document["learned"] |= {"document": UNDERSTOOD, "sheet": SHEET}
    document["reading"]["facts"]["written_by_agent"] = {"approved_by": "Ada", "approved_at": None, "producer": None}
    passages(document["id"], "Brandschutzkonzept, siehe Plan EP-05.")

    response = await push({"documents": [document]})

    assert response.json() == {"written": 1}
    row = stored()[document["id"]]
    assert row.summary == "Brandschutzkonzept für das Wohnhaus."
    assert (row.tags, row.topics) == (["Gutachten", "Brandschutz"], ["Fluchtwege"])
    assert row.revision_facts == {
        "document_number": "EP-05",
        "revision": "C",
        "revision_date": "2026-03-04",
        "scale": "1:100",
        "title": "Grundriss EG",
        "page": 1,
    }
    assert row.dossier == {
        "version": 2,
        "document_type": "fire_safety_concept",
        "title": "Brandschutzkonzept",
        "summary": "Brandschutzkonzept für das Wohnhaus.",
        "parties": [{"role": "architect", "name": "Büro Muster"}],
        "dates": [{"kind": "issued", "date": "2026-03-04"}],
        "place": {"address": "Hauptstraße 1", "municipality": "Wien", "state": None},
        "facts": [{"key": "building_class", "value": "3", "unit": None, "page": 2, "quote": "Gebäudeklasse 3"}],
    }
    assert json.loads(rows._get_column(SCOPE, NAME, "provenance", document_id=document["id"])) == {
        "authored_by": "agent",
        "approved_by": "Ada",
    }


MAIL_ORIGIN = {
    "sent_at": "2026-10-19T08:12:00Z",
    "from_name": "Maria Huber",
    "from_domain": "example.com",
    "sender_trust": "external_unverified",
    "locale": "de",
}
MAIL_THREAD = {"latest_sent_at": "2026-10-19T08:12:00Z", "message_count": 3, "locale": "de"}


def filed_from_a_mail(document: dict[str, Any], **facts: Any) -> dict[str, Any]:
    reading = {**document["reading"], "facts": {**document["reading"]["facts"], "filed_mail": True, **facts}}
    return {**document, "reading": reading}


@pytest.mark.parametrize(("fact", "told"), [("mail_origin", MAIL_ORIGIN), ("mail_thread", MAIL_THREAD)])
async def test_a_document_filed_from_a_mail_keeps_what_the_mail_said(rows, fact, told):
    document = by_state(fixture())["searchable"][0]
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")

    await push({"documents": [filed_from_a_mail(document, **{fact: told})]})

    assert getattr(stored()[document["id"]], fact) == told


async def test_only_a_file_that_came_without_a_mail_clears_what_the_mail_said(rows):
    document = by_state(fixture())["searchable"][0]
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")
    await push({"documents": [filed_from_a_mail(document, mail_origin=MAIL_ORIGIN)]})

    told_by_an_older_web_app = {**filed_from_a_mail(document), "revision": document["revision"] + 1}
    await push({"documents": [told_by_an_older_web_app]})
    assert stored()[document["id"]].mail_origin == MAIL_ORIGIN
    await push({"documents": [{**document, "revision": document["revision"] + 2}]})

    assert stored()[document["id"]].mail_origin is None


async def test_a_photo_keeps_when_and_where_it_was_taken_until_another_file_replaces_it(rows):
    photo = by_state(fixture())["searchable"][0]
    place = {"latitude": 48.208367, "longitude": 16.366667}
    taken = {"captured_at": "2026-08-27T10:15:30+02:00", "position": place, "camera": "Canon EOS R6"}
    passages(photo["id"], "Eine Baustelle mit Kran.")

    await push({"documents": [{**photo, "learned": {**photo["learned"], "capture": taken}}]})
    assert stored()[photo["id"]].capture == {
        "captured_at": "2026-08-27T10:15:30+02:00",
        **place,
        "camera": "Canon EOS R6",
    }
    scan = {**photo["learned"], "capture": None}
    await push({"documents": [{**photo, "learned": scan, "revision": photo["revision"] + 1}]})

    assert stored()[photo["id"]].capture is None


async def test_a_forgotten_document_loses_its_row_and_a_late_push_does_not_bring_it_back(rows):
    states = by_state(fixture())
    searchable, forgotten = states["searchable"][0], states["forgotten"][0]
    passages(searchable["id"], "Der Plan zeigt das Erdgeschoss.")
    await push({"documents": [searchable]})
    assert searchable["id"] in stored()

    gone = {**forgotten, "id": searchable["id"], "revision": searchable["revision"] + 1}
    response = await push({"documents": [gone]})

    assert response.json() == {"removed": 1}
    assert searchable["id"] not in stored()
    assert (await push({"documents": [searchable]})).json() == {"stale": 1}
    assert searchable["id"] not in stored()


async def test_a_forgotten_document_whose_row_would_not_go_is_asked_for_again(rows):
    states = by_state(fixture())
    searchable, forgotten = states["searchable"][0], states["forgotten"][0]
    passages(searchable["id"], "Der Plan zeigt das Erdgeschoss.")
    await push({"documents": [searchable]})
    gone = {**forgotten, "id": searchable["id"], "revision": searchable["revision"] + 1}

    with rows._sync_engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TRIGGER locked BEFORE DELETE ON document_metadata BEGIN SELECT RAISE(ABORT, 'locked'); END"
        )
    refused = await push({"documents": [gone]})
    with rows._sync_engine.begin() as conn:
        conn.exec_driver_sql("DROP TRIGGER locked")
    again = await push({"documents": [gone]})

    assert refused.json() == {"not_written": 1, "refused": [searchable["id"]]}
    assert again.json() == {"removed": 1}
    assert searchable["id"] not in stored()


async def test_a_first_read_starts_the_revision_judge_with_ids_only(rows, steps):
    searchable = by_state(fixture())["searchable"][0]
    passages(searchable["id"], "Der Plan zeigt das Erdgeschoss.")

    await push({"documents": [searchable]}, headers={**TOKEN, "x-organization-id": "org_1"})

    (step,) = steps
    assert step.model_dump() == {
        "kind": "judge",
        "collection": SCOPE,
        "document_id": searchable["id"],
        "file": searchable["file"],
        "organization_id": "org_1",
        "drawing": True,
    }


async def test_a_new_file_starts_the_change_summary_and_keeps_the_summary_before(rows, steps):
    searchable = by_state(fixture())["searchable"][1]
    passages(searchable["id"], "Der alte Lageplan.")
    await push({"documents": [searchable]})
    before = stored()[searchable["id"]].summary
    newer = {**searchable, "revision": searchable["revision"] + 1, "file": "00000000-0000-0000-0000-0000000000ff"}
    passages(searchable["id"], "Der neue Lageplan.")

    await push({"documents": [newer]})

    assert [(step.kind, step.file) for step in steps] == [("judge", searchable["file"]), ("change", newer["file"])]
    applied = learned_revisions.last_applied(searchable["id"])
    assert (applied.file, applied.previous_summary) == (newer["file"], before)


async def test_a_placed_push_of_the_same_file_starts_no_step_and_keeps_the_summary_before(rows, steps):
    searchable = by_state(fixture())["searchable"][1]
    passages(searchable["id"], "Der alte Lageplan.")
    await push({"documents": [searchable]})
    newer = {**searchable, "revision": searchable["revision"] + 1, "file": "00000000-0000-0000-0000-0000000000ff"}
    await push({"documents": [newer]})
    kept = learned_revisions.last_applied(searchable["id"]).previous_summary

    placed = {**newer, "revision": newer["revision"] + 1}
    response = await push({"documents": [placed]})

    assert response.json() == {"written": 1}
    assert [step.kind for step in steps] == ["judge", "change"]
    assert learned_revisions.last_applied(searchable["id"]).previous_summary == kept is not None


async def test_a_base_corpus_text_starts_no_step(rows, steps):
    searchable = {**by_state(fixture())["searchable"][1], "scope": "base_corpus"}
    passages(searchable["id"], "Ein Text der Basis.", scope="base_corpus")

    assert (await push({"documents": [searchable]})).json() == {"written": 1}
    assert steps == []


async def test_a_document_moved_to_another_scope_leaves_no_row_behind(rows):
    document = by_state(fixture())["searchable"][0]
    moved = {**document, "scope": "proj_two", "revision": document["revision"] + 1}
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.", scope="proj_two")

    await push({"documents": [document]})
    await push({"documents": [moved]})

    assert stored() == {}
    assert set(stored("proj_two")) == {document["id"]}


async def test_a_corpus_file_takes_over_the_row_kept_under_its_name(rows):
    document = {**by_state(fixture())["searchable"][0], "scope": "base_corpus", "name": "OIB-RL_2_Brandschutz.pdf"}
    rows.register("base_corpus", document["name"], "An earlier reading.")
    rows.set_display_title("base_corpus", document["name"], "A title a person gave")
    passages(document["id"], "Brandschutz. Diese Richtlinie gilt.", scope="base_corpus", name=document["name"])

    response = await push({"documents": [document]})

    assert response.json() == {"written": 1}
    row = stored("base_corpus")[document["id"]]
    assert len(get_available_documents("base_corpus")) == 1
    assert (row.doc_class, row.display_title) == ("oib_guideline", "A title a person gave")


async def test_a_searchable_document_without_a_passage_keeps_no_row(rows):
    document = by_state(fixture())["searchable"][0]
    rows.register(SCOPE, NAME, "An earlier reading.", document_id=document["id"])

    response = await push({"documents": [document]})

    assert response.json() == {"removed": 1}
    assert stored() == {}


async def test_a_document_read_again_keeps_the_day_it_was_added(rows):
    document = by_state(fixture())["searchable"][0]
    document["reading"]["facts"]["added"] = "2026-10-19T10:49:00Z"
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")
    failed = {**by_state(fixture())["failed"][0], "id": document["id"], "revision": document["revision"] + 1}

    await push({"documents": [document]})
    await push({"documents": [failed]})
    assert stored() == {}
    await push({"documents": [{**document, "revision": document["revision"] + 2}]})

    assert stored()[document["id"]].added_at == "2026-10-19"


async def test_only_an_internal_caller_may_push(rows):
    anonymous = await push(fixture(), headers=None)
    wrong = await push(fixture(), headers={"x-internal-token": "guess"})
    malformed = await push({"told": []})

    assert (anonymous.status_code, wrong.status_code, malformed.status_code) == (403, 403, 422)
    assert stored() == {}


async def test_a_document_that_does_not_fit_the_contract_is_asked_for_again_alone(rows):
    document = by_state(fixture())["searchable"][0]
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")
    unknown = {**document, "id": "d-new", "state": "pondering"}

    response = await push({"documents": [unknown, document]})

    assert response.status_code == 200
    assert response.json() == {"written": 1, "refused": ["d-new"]}
    assert set(stored()) == {document["id"]}


async def test_a_row_that_cannot_be_written_is_asked_for_again(rows, monkeypatch):
    from knowledge_layer import learned

    document = by_state(fixture())["searchable"][0]
    passages(document["id"], "Der Plan zeigt das Erdgeschoss.")

    def store_down(*args: object) -> list[object]:
        raise RuntimeError("store down")

    with monkeypatch.context() as broken:
        broken.setattr(learned, "_passages", store_down)
        refused = await push({"documents": [document]})
    again = await push({"documents": [document]})

    assert (refused.status_code, refused.json()) == (200, {"not_written": 1, "refused": [document["id"]]})
    assert again.status_code == 200 and again.json() == {"written": 1}


def test_the_service_names_its_values_as_the_rows_do():
    schemas = json.loads(CONTRACT.read_text(encoding="utf-8"))["components"]["schemas"]

    assert tuple(schemas["DocumentType"]["enum"]) == dossier.DOCUMENT_TYPES
    assert tuple(schemas["Role"]["enum"]) == dossier.PARTY_ROLES
    assert tuple(schemas["DateKind"]["enum"]) == dossier.DATE_KINDS
    assert tuple(schemas["FactKey"]["enum"]) == dossier.FACT_KEYS
    assert tuple(schemas["TypeTag"]["enum"]) == DOCUMENT_TYPE_TAGS
    assert tuple(schemas["Discipline"]["enum"]) == DISCIPLINE_TAGS


def test_the_file_service_tells_this_route_where_compose_points_it():
    told = yaml.safe_load(COMPOSE.read_text(encoding="utf-8"))["services"]["files"]["environment"]

    assert told["FILES_AGENT_CHANGES_URL"].rstrip("}").endswith(LEARNED_PATH)

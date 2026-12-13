import asyncio
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.knowledge.document_metadata_store import DocumentMetadataStore
from agent.knowledge.factory import clear_active_ingestor
from agent.knowledge.factory import configure_summary_db
from agent.knowledge.factory import set_active_ingestor
from agent_host.routes import document_edits
from agent_host.routes.documents import add_document_routes

COLLECTION = "proj_a"
BESTAND = "aaaaaaaa-0000-4000-8000-00000000000a"
DRAFT = "bbbbbbbb-0000-4000-8000-00000000000b"
BY_ID = f"/v1/collections/{COLLECTION}/documents/by-id"


@pytest.fixture
def store(tmp_path: Path, monkeypatch):
    db_url = f"sqlite:///{tmp_path / 'by-id.db'}"
    DocumentMetadataStore._tables_initialized.discard(db_url)
    configure_summary_db(db_url)
    store = DocumentMetadataStore(db_url)
    store.register(COLLECTION, "Plan.pdf", "Der Bestand.", ["Grundriss"], document_id=BESTAND)
    store.register(COLLECTION, "Plan.pdf", "Der Entwurf.", ["Grundriss"], document_id=DRAFT)
    monkeypatch.setattr(document_edits, "stored_file_name", lambda collection, document_id: "Plan.pdf")
    yield store
    with DocumentMetadataStore._cache_lock:
        for cache in (DocumentMetadataStore._sync_engine_cache, DocumentMetadataStore._async_engine_cache):
            engine = cache.pop(db_url, (None, None))[0]
            if engine is not None:
                disposed = engine.dispose()
                if asyncio.iscoroutine(disposed):
                    asyncio.run(disposed)


@pytest.fixture
def ingestor():
    ingestor = MagicMock()
    ingestor.backend_name = "test"
    ingestor.get_document_visual_details.return_value = [{"page": 2}]
    set_active_ingestor(ingestor)
    yield ingestor
    clear_active_ingestor()


@pytest.fixture
def app(ingestor):
    app = FastAPI()
    router = APIRouter()
    add_document_routes(router)
    app.include_router(router)
    return app


async def _patch(app, path: str, body: dict):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.patch(path, json=body)


def _by_id(store: DocumentMetadataStore) -> dict[str, object]:
    return {doc.document_id: doc for doc in store.get_all(COLLECTION)}


async def test_an_edit_by_id_touches_only_that_document_of_a_shared_name(app, store):
    before = _by_id(store)[BESTAND].display_title

    response = await _patch(app, f"{BY_ID}/{DRAFT}/display-title", {"display_title": "Entwurf, Stand März"})

    assert response.status_code == 200
    assert response.json()["document_id"] == DRAFT and response.json()["file_name"] == "Plan.pdf"
    documents = _by_id(store)
    assert documents[DRAFT].display_title == "Entwurf, Stand März"
    assert documents[BESTAND].display_title == before


async def test_an_unknown_id_is_a_404_naming_the_id(app, store, monkeypatch):
    monkeypatch.setattr(document_edits, "stored_file_name", lambda collection, document_id: "")
    unknown = "cccccccc-0000-4000-8000-00000000000c"

    response = await _patch(app, f"{BY_ID}/{unknown}/display-title", {"display_title": "Schnitt"})

    assert response.status_code == 404 and unknown in response.json()["detail"]


async def test_the_name_route_still_edits_a_document_whose_name_is_its_own(app, tmp_path, monkeypatch):
    db_url = f"sqlite:///{tmp_path / 'by-name.db'}"
    DocumentMetadataStore._tables_initialized.discard(db_url)
    configure_summary_db(db_url)
    store = DocumentMetadataStore(db_url)
    store.register(COLLECTION, "Schnitt.pdf", "Ein Schnitt.", ["Schnitt"])

    response = await _patch(
        app, f"/v1/collections/{COLLECTION}/documents/Schnitt.pdf/display-title", {"display_title": "Schnitt A"}
    )

    assert response.status_code == 200 and "document_id" not in response.json()
    (document,) = store.get_all(COLLECTION)
    assert document.display_title == "Schnitt A"

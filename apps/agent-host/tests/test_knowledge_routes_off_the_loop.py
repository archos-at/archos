from __future__ import annotations

import threading
from datetime import datetime

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.knowledge.factory import clear_active_ingestor
from agent.knowledge.factory import set_active_ingestor
from agent.knowledge.schema import CollectionInfo
from agent.knowledge.schema import FileInfo
from agent.knowledge.schema import FileStatus
from agent_host.routes import document_edits as edits_module
from agent_host.routes import documents as documents_module
from agent_host.routes.collection_routes import add_collection_routes
from agent_host.routes.documents import add_document_routes


class _RecordingIngestor:
    backend_name = "test"

    def __init__(self) -> None:
        self.calls: list[tuple[str, threading.Thread]] = []

    def _record(self, name: str) -> None:
        self.calls.append((name, threading.current_thread()))

    def get_collection(self, name):
        self._record("get_collection")
        return CollectionInfo(
            name=name, backend="test", created_at=datetime(2026, 1, 1), updated_at=datetime(2026, 1, 1)
        )

    def create_collection(self, name, description=None, metadata=None):
        self._record("create_collection")
        return self.get_collection(name)

    def delete_collection(self, name):
        self._record("delete_collection")
        return True

    def list_files(self, collection_name):
        self._record("list_files")
        return [
            FileInfo(file_id="f1", file_name="plan.pdf", collection_name=collection_name, status=FileStatus.SUCCESS)
        ]

    def get_document_visual_details(self, collection_name, file_name):
        self._record("get_document_visual_details")
        return [{"page": 1, "description": "Grundriss"}]


@pytest.fixture
def ingestor():
    recording = _RecordingIngestor()
    set_active_ingestor(recording)
    yield recording
    clear_active_ingestor()


@pytest.fixture
def client(ingestor):
    app = FastAPI()
    router = APIRouter()
    add_collection_routes(router)
    add_document_routes(router)
    app.include_router(router)
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.fixture
def store_threads(monkeypatch):
    threads: list[tuple[str, threading.Thread]] = []

    def recorder(name, result):
        def call(*_args, **_kwargs):
            threads.append((name, threading.current_thread()))
            return result

        return call

    monkeypatch.setattr(edits_module, "set_document_display_title", recorder("set_document_display_title", True))

    async def no_summaries(_collection):
        return []

    monkeypatch.setattr(documents_module, "get_available_documents_async", no_summaries)
    return threads


def _on_the_loop(calls: list[tuple[str, threading.Thread]]) -> list[str]:
    loop_thread = threading.current_thread()
    return [name for name, thread in calls if thread is loop_thread]


async def test_the_ingestor_is_never_called_on_the_event_loop(client, ingestor, store_threads):
    async with client as http:
        listed = await http.get("/v1/collections/proj_a/documents")
        details = await http.get("/v1/collections/proj_a/documents/plan.pdf/visual-details")
        created = await http.post("/v1/collections", json={"name": "proj_b"})
        fetched = await http.get("/v1/collections/proj_b")
        dropped = await http.delete("/v1/collections/proj_b")

    assert [row["file_name"] for row in listed.json()] == ["plan.pdf"]
    assert details.json() == {"details": [{"page": 1, "description": "Grundriss"}]}
    assert created.status_code == 201 and fetched.json()["name"] == "proj_b"
    assert dropped.json() == {"success": True, "collection": "proj_b"}

    called = {name for name, _ in ingestor.calls}
    assert called >= {
        "get_collection",
        "create_collection",
        "delete_collection",
        "list_files",
        "get_document_visual_details",
    }, "a fake method was never reached; the routes are not wired to it"
    assert _on_the_loop(ingestor.calls) == [], "these ingestor calls blocked the event loop"


async def test_the_metadata_store_is_never_written_on_the_event_loop(client, store_threads):
    async with client as http:
        title = await http.patch(
            "/v1/collections/proj_a/documents/plan.pdf/display-title", json={"display_title": "Plan EG"}
        )

    assert title.json()["display_title"] == "Plan EG"
    assert len(store_threads) == 1
    assert _on_the_loop(store_threads) == [], "these metadata-store writes blocked the event loop"

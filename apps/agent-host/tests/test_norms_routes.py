from __future__ import annotations

import tempfile
from pathlib import Path
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.common import norm_registry
from agent.knowledge import norm_store
from agent.knowledge.norm_store import NormRegistryStore
from agent_host.routes import norms as norms_module
from agent_host.routes.norms import add_norm_routes


@pytest.fixture
def configured_store():
    with tempfile.TemporaryDirectory() as tmpdir:
        db_url = f"sqlite:///{Path(tmpdir) / 'norms.db'}"
        NormRegistryStore._tables_initialized.discard(db_url)
        store = norm_store.configure_norm_store(db_url)
        assert store is not None
        yield store
        norm_registry.set_db_loader(None)
        norm_registry.reset_registry_cache()
        norm_store._norm_store = None
        NormRegistryStore.dispose_all_engines()


@pytest.fixture
def app(configured_store):
    app = FastAPI()
    router = APIRouter()
    add_norm_routes(router)
    app.include_router(router)
    return app


def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_get_open_when_admin_token_unset(app, monkeypatch):
    monkeypatch.setattr(norms_module, "_ADMIN_TOKEN", None)
    async with _client(app) as client:
        resp = await client.get("/v1/admin/norms")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_get_rejects_wrong_admin_token(app, monkeypatch):
    monkeypatch.setattr(norms_module, "_ADMIN_TOKEN", "secret")
    async with _client(app) as client:
        resp = await client.get("/v1/admin/norms", headers={"X-Admin-Token": "wrong"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_get_accepts_correct_admin_token(app, monkeypatch):
    monkeypatch.setattr(norms_module, "_ADMIN_TOKEN", "secret")
    async with _client(app) as client:
        resp = await client.get("/v1/admin/norms", headers={"X-Admin-Token": "secret"})
    assert resp.status_code == 200


def _fake_hit(**kwargs):
    hit = MagicMock()
    hit.metadata = kwargs.get("metadata", {})
    hit.title = kwargs.get("title", "")
    hit.document_number = kwargs.get("document_number", "")
    hit.citation_url = kwargs.get("citation_url", "")
    hit.full_law_url = kwargs.get("full_law_url", "")
    return hit


def _fake_ris_client(hits):
    result = MagicMock()
    result.hits = hits
    result.total = len(hits)
    client = MagicMock()
    client.search = AsyncMock(return_value=result)
    client.aclose = AsyncMock()
    return MagicMock(return_value=client)


@pytest.mark.asyncio
async def test_verify_returns_filtered_candidates(app, monkeypatch):
    monkeypatch.setattr(norms_module, "_ADMIN_TOKEN", None)
    hits = [
        _fake_hit(
            metadata={"Kurztitel": "Bauordnung für Wien", "Paragraph/Artikel": "§ 0"},
            document_number="LWI40000225",
            citation_url="https://ris.example/cite",
            full_law_url="https://ris.example/GeltendeFassung?Gesetzesnummer=20000006",
        ),
        _fake_hit(metadata={"Kurztitel": "Bauordnung für Wien", "Paragraph/Artikel": "§ 3"}),
        _fake_hit(
            metadata={"Kurztitel": "Bauordnung für Wien (Novelle)", "Paragraph/Artikel": "§ 0"},
            full_law_url="https://ris.example/x",
        ),
    ]

    body = {
        "title_query": "Bauordnung für Wien",
        "application": "LrKons",
        "federal_state": "Wien",
        "expect": "Bauordnung",
        "exclude": ["Novelle"],
    }
    async with _client(app) as client:
        with patch("public_sources.client.SourceClient", _fake_ris_client(hits)):
            resp = await client.post("/v1/admin/norms/verify", json=body)

    assert resp.status_code == 200
    data = resp.json()
    assert len(data["candidates"]) == 1
    assert data["candidates"][0]["document_number"] == "LWI40000225"
    assert "verified_at" in data


@pytest.mark.asyncio
async def test_verify_ris_error_is_502(app, monkeypatch):
    monkeypatch.setattr(norms_module, "_ADMIN_TOKEN", None)
    from public_sources.client import SourceRequestError

    client_obj = MagicMock()
    client_obj.search = AsyncMock(side_effect=SourceRequestError("boom"))
    client_obj.aclose = AsyncMock()

    body = {"title_query": "X", "application": "LrKons"}
    async with _client(app) as client:
        with patch("public_sources.client.SourceClient", MagicMock(return_value=client_obj)):
            resp = await client.post("/v1/admin/norms/verify", json=body)

    assert resp.status_code == 502

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.bff_http import INTERNAL_TOKEN_HEADER
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent_host.routes import internal_tools
from agent_host.routes.internal_tools import add_internal_tool_routes

TOKEN = "real-secret"  # pragma: allowlist secret
FILE = "rl-2-2023.pdf"
TITLE = "Richtlinie 2, Ausgabe 2023"
RUNNING_TITLE = "Richtlinie 2 — Brandschutz"
CAPTION = "Tabelle 2a: Anforderungen an Treppenhäuser im Verlauf des einzigen Fluchtweges"
HEADER = "| Gegenstand | GK 2 (1) | GK 3 | GK 4 |"
PARTS = (
    "| 1 Wände von Treppenhäusern |  |  |  |\n| 1.1 in oberirdischen Geschoßen (2) | REI 30 | REI 60 | REI 60 |",
    "| 7 Außentreppen | A2 | A2 | A2 |\n| (1) Gilt nicht für Reihenhäuser; |  |  |  |",
    "| (2) Die Bauteile müssen treppenhausseitig aus Baustoffen A2 bestehen; |  |  |  |",
)


def _stored(number: int, rows: str) -> Chunk:
    return Chunk(
        chunk_id=f"tabelle-2a:{number}",
        content=f"{RUNNING_TITLE}\n{CAPTION} (Teil {number} von 3)\n\n{HEADER}\n|---|---|---|---|\n{rows}",
        score=1.0,
        file_name=FILE,
        page_number=27,
        display_citation=f"{FILE}, p.27",
        content_type=ContentType.TABLE,
        metadata={
            "clause_id": "Tabelle 2a",
            "clause_path": CAPTION,
            "chunking": "table",
            "table_part": number,
            "page_label": "27",
            "collection": "base_corpus",
            "shelf": "base",
        },
    )


class _Store:
    async def retrieve(self, query, collection_name, top_k, filters):
        chunks = [_stored(number, rows) for number, rows in enumerate(PARTS, 1)]
        return SimpleNamespace(chunks=chunks, success=True, error_message=None)


class _ReadPassage:
    def __init__(self, info: Any) -> None:
        self.input_schema = info.input_schema
        self.single_fn = info.single_fn

    async def ainvoke(self, value: Any) -> Any:
        return await self.single_fn(value)


def _headers() -> dict[str, str]:
    payload = {
        "organizationId": "org_1",
        "userId": "user_1",
        "projectId": "proj_1",
        "collectionScope": [{"collection": "base_corpus", "shelf": "base", "countries": ["AT"]}],
        "issuedAt": int(time.time() * 1000),
    }
    raw = json.dumps(payload)
    return {
        INTERNAL_TOKEN_HEADER: TOKEN,
        REQUEST_CONTEXT_ENVELOPE_HEADER: base64.urlsafe_b64encode(raw.encode()).rstrip(b"=").decode(),
        REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: hmac.new(TOKEN.encode(), raw.encode(), hashlib.sha256).hexdigest(),
    }


@pytest.fixture
async def door(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")

    async def _documents(collection: str):
        return [SimpleNamespace(file_name=FILE, display_title=TITLE, summary=None, tags=None)]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: _Store())
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    async with read_passage(ReadPassageConfig(), builder) as info:
        tool = _ReadPassage(info)

        class Builder:
            async def get_function(self, name: str) -> _ReadPassage:
                return tool

        monkeypatch.setattr(internal_tools, "get_active_builder", lambda: Builder())
        router = APIRouter()
        add_internal_tool_routes(router)
        app = FastAPI()
        app.include_router(router)
        yield TestClient(app)


async def test_a_table_cut_in_parts_reaches_every_client_as_one_table(door):
    response = door.post(
        "/v1/internal/tools/read_passage",
        json={"arguments": {"document": TITLE, "clause": "Tabelle 2a"}},
        headers=_headers(),
    )

    assert response.status_code == 200, response.text
    text = response.json()["result"]
    assert text.startswith(f'1 passage of "{TITLE}", clause Tabelle 2a')
    assert "Teil 1 von 3" not in text
    assert RUNNING_TITLE not in text
    assert text.count(CAPTION) == 1
    assert text.count(HEADER) == 1
    assert "> (1) Gilt nicht für Reihenhäuser;\n> (2) Die Bauteile" in text
    assert len(response.json()["sources"]) == 1

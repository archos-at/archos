from __future__ import annotations

import math
import os
import random
import uuid

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.knowledge.factory import clear_active_retriever
from agent.knowledge.factory import set_active_retriever
from agent.project_context import ORGANIZATION_ID_HEADER
from agent_host.routes.document_search import add_document_search_routes

DIM = 8


def _unit(seed: str) -> list[float]:
    rng = random.Random(seed)
    vector = [rng.uniform(-1, 1) for _ in range(DIM)]
    norm = math.sqrt(sum(x * x for x in vector))
    return [x / norm for x in vector]


def _at(query: list[float], cosine: float, seed: str) -> list[float]:
    noise = _unit(seed)
    dot = sum(q * n for q, n in zip(query, noise, strict=True))
    orthogonal = [n - dot * q for q, n in zip(query, noise, strict=True)]
    norm = math.sqrt(sum(x * x for x in orthogonal))
    side = math.sqrt(1 - cosine * cosine)
    return [cosine * q + side * o / norm for q, o in zip(query, orthogonal, strict=True)]


QUERY = _unit("Fluchttreppe")


@pytest.fixture
def stack(monkeypatch):
    url = os.environ.get("QDRANT_TEST_URL", "").strip()
    if not url:
        if os.environ.get("CI"):
            pytest.fail("QDRANT_TEST_URL is unset on CI: the Qdrant service container is missing")
        pytest.skip("QDRANT_TEST_URL not set")
    from knowledge_layer.search import LlamaIndexRetriever
    from knowledge_layer.vector_store import ALIASES
    from knowledge_layer.vector_store import FIRST_VERSION
    from knowledge_layer.vector_store import Physical
    from knowledge_layer.vector_store import get_store
    from knowledge_layer.vector_store import reset_store

    suffix = uuid.uuid4().hex[:8]
    monkeypatch.setitem(ALIASES, Physical.CORPUS, f"route_corpus_{suffix}")
    monkeypatch.setitem(ALIASES, Physical.OFFICE, f"route_office_{suffix}")
    monkeypatch.setenv("QDRANT_URL", url)
    monkeypatch.delenv("REQUIRE_AUTH", raising=False)
    reset_store()
    retriever = LlamaIndexRetriever({"embed_model": "test-model", "embed_base_url": "https://test"})
    retriever._initialized = True
    retriever.hybrid_search = False
    monkeypatch.setattr(retriever, "_embed_query_cached", lambda query: QUERY)
    set_active_retriever(retriever)
    app = FastAPI()
    router = APIRouter()
    add_document_search_routes(router)
    app.include_router(router)
    store = get_store(retriever._identity())
    yield app, store
    clear_active_retriever()
    for physical in Physical:
        name = ALIASES[physical] + FIRST_VERSION
        if store.client.collection_exists(name):
            store.client.delete_collection(name)
    reset_store()


def _put(store, scope: str, *files: tuple[str, float], **payload) -> None:
    from knowledge_layer_testing.chunk_writer import ChunkRecord
    from knowledge_layer_testing.chunk_writer import upsert

    upsert(
        store,
        scope,
        [
            ChunkRecord(str(uuid.uuid4()), "", _at(QUERY, cosine, f"{scope}/{name}"), {"file_name": name, **payload})
            for name, cosine in files
        ],
    )


def _client(app) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test", headers={ORGANIZATION_ID_HEADER: "org_test"}
    )


async def test_documents_interleave_across_projects_in_the_real_answer(stack):
    app, store = stack
    _put(store, "proj_00", ("strong.pdf", 0.95), *[(f"weak{n}.pdf", 0.60) for n in range(15)])
    for index in range(1, 40):
        _put(store, f"proj_{index:02d}", (f"doc{index}.pdf", 0.85))
    collections = [f"proj_{index:02d}" for index in range(40)]

    async with _client(app) as client:
        res = await client.post(
            "/v1/collections/search",
            json={"query": "Fluchttreppe", "collections": collections, "groups": 40, "files_per_group": 10},
        )

    assert res.status_code == 200
    hits = res.json()["hits"]
    first_page = [hit["collection"] for hit in hits[:10]]
    assert first_page[0] == "proj_00" and hits[0]["file_name"] == "strong.pdf"
    assert "proj_00" not in first_page[1:]
    assert len(set(first_page)) == 10
    assert {hit["collection"] for hit in hits} <= set(collections)


async def test_declared_project_facts_filter_the_grouped_search(stack):
    from knowledge_layer.vector_store import project_payload

    from agent_host.models.document_search import ProjectFacts

    def declared(method: str) -> dict:
        return project_payload(ProjectFacts(construction_method=[method]).to_store(), "closed")

    app, store = stack
    _put(store, "proj_a", ("a.pdf", 0.80), **declared("stahlbeton"))
    _put(store, "proj_b", ("b.pdf", 0.70), **declared("holzbau"))

    async with _client(app) as client:
        filtered = await client.post(
            "/v1/collections/search",
            json={
                "query": "q",
                "collections": ["proj_a", "proj_b"],
                "filters": {"project_facts": {"construction_method": ["holzbau"]}},
            },
        )

    assert [hit["collection"] for hit in filtered.json()["hits"]] == ["proj_b"]


async def test_a_superseded_revision_stays_out_of_the_grouped_search(stack):
    app, store = stack
    _put(store, "proj_a", ("plan_index_b.pdf", 0.90), superseded=True)
    _put(store, "proj_a", ("plan_index_c.pdf", 0.80))
    _put(store, "proj_b", ("detail.pdf", 0.70))

    async with _client(app) as client:
        plain = await client.post("/v1/collections/search", json={"query": "q", "collections": ["proj_a", "proj_b"]})
        tagged = await client.post(
            "/v1/collections/search",
            json={"query": "q", "collections": ["proj_a", "proj_b"], "filters": {"document_types": ["Plan"]}},
        )

    assert plain.status_code == 200
    assert [hit["file_name"] for hit in plain.json()["hits"]] == ["plan_index_c.pdf", "detail.pdf"]
    assert tagged.status_code == 200 and tagged.json()["hits"] == []

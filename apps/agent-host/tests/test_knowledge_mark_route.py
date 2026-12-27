from __future__ import annotations

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent_host.routes.internal_auth import _TOKEN_HEADERS
from agent_host.routes.knowledge_mark import add_knowledge_mark_routes

TOKEN = "knowledge-mark-test-token"
TEXT = "OIB-RL_2.pdf"


class _Corpus:
    def __init__(self, monkeypatch) -> None:
        from agent import corpus_store
        from agent import oib_sync

        self.files = {TEXT}
        self.marks: dict[str, corpus_store.FileMark] = {
            TEXT: corpus_store.FileMark(country_id="AT", edition_id="edition:rl2")
        }
        self.declared: list[str] = []
        self.refuse = False
        monkeypatch.setattr(corpus_store, "get_file", lambda name: object() if name in self.files else None)
        monkeypatch.setattr(corpus_store, "get_mark", self.marks.get)
        monkeypatch.setattr(corpus_store, "set_mark", self.marks.__setitem__)
        monkeypatch.setattr(oib_sync, "declare_mark", self.declare)

    def declare(self, name: str) -> bool:
        if self.refuse:
            raise RuntimeError("the file service is down")
        self.declared.append(name)
        return True


@pytest.fixture
def corpus(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    return _Corpus(monkeypatch)


def _app() -> FastAPI:
    app = FastAPI()
    router = APIRouter()
    add_knowledge_mark_routes(router)
    app.include_router(router)
    return app


async def _put(body: dict, token: str | None = TOKEN, collection: str = "base_corpus"):
    headers = {_TOKEN_HEADERS[0]: token} if token is not None else {}
    async with AsyncClient(transport=ASGITransport(app=_app()), base_url="http://test") as client:
        return await client.put(f"/v1/collections/{collection}/knowledge-mark", json=body, headers=headers)


@pytest.mark.parametrize("collection", ["base_corpus", "oib_knowledge"])
async def test_a_withdrawal_lands_on_the_corpus_row_keeps_its_country_and_is_declared_again(corpus, collection):
    from agent import corpus_store

    response = await _put({"file_name": TEXT, "released": False}, collection=collection)

    assert response.status_code == 200
    assert response.json() == {
        "collection": collection,
        "file_name": TEXT,
        "edition_id": None,
        "released": False,
        "declared": True,
    }
    assert corpus.marks[TEXT] == corpus_store.FileMark(country_id="AT", edition_id="edition:rl2", released=False)
    assert corpus.declared == [TEXT]


async def test_null_clears_only_the_field_it_names(corpus):
    from agent import corpus_store

    response = await _put({"file_name": TEXT, "edition_id": None})

    assert response.status_code == 200
    assert corpus.marks[TEXT] == corpus_store.FileMark(country_id="AT", edition_id=None, released=None)


@pytest.mark.parametrize("token", [None, "wrong"])
async def test_without_the_internal_token_nothing_is_marked(corpus, token):
    response = await _put({"file_name": TEXT, "released": False}, token=token)

    assert response.status_code == 403
    assert corpus.declared == [] and corpus.marks[TEXT].released is None


async def test_an_office_collection_is_not_marked_here(corpus):
    response = await _put({"file_name": TEXT, "released": False}, collection="office_shelf_org_1")

    assert response.status_code == 404
    assert corpus.declared == []


async def test_a_text_the_corpus_does_not_hold_is_a_404(corpus):
    response = await _put({"file_name": "unknown.pdf", "released": False})

    assert response.status_code == 404 and "unknown.pdf" in response.json()["detail"]
    assert "unknown.pdf" not in corpus.marks


async def test_a_declaration_the_file_service_refuses_is_a_502(corpus):
    corpus.refuse = True

    assert (await _put({"file_name": TEXT, "released": False})).status_code == 502

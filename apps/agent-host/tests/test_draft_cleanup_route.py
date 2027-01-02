from __future__ import annotations

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langgraph.store.memory import InMemoryStore

from agent.tools.documents import draft_store
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace

_TOKEN = "real-internal-secret"
CONVERSATION = "conv-cleanup-1"
OTHER = "conv-cleanup-2"


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def _get_store(dsn: str | None = None) -> InMemoryStore:
        return memory

    monkeypatch.setattr(draft_store, "get_draft_store", _get_store)
    return memory


@pytest.fixture
def client(store) -> TestClient:
    from agent_host.routes.drafts import add_draft_routes
    from agent_host.routes.maintenance import add_maintenance_routes

    router = APIRouter()
    add_draft_routes(router)
    add_maintenance_routes(router)
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def prod_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_TOKEN", _TOKEN)
    monkeypatch.setenv("APP_ENV", "production")


async def _write(store: InMemoryStore, conversation_id: str, name: str) -> None:
    backend = DraftBackend(store=store, conversation_id=conversation_id)
    result = await backend.awrite(f"{DRAFT_ROOT}{name}.md", f"# {name}\n\nText.\n")
    assert result.error is None


def _keys(store: InMemoryStore, conversation_id: str) -> list[str]:
    return [item.key for item in store.search(draft_namespace(conversation_id))]


def _delete(client: TestClient, conversation_id: str = CONVERSATION, token: str | None = _TOKEN):
    headers = {} if token is None else {"x-internal-token": token}
    return client.delete(f"/v1/drafts/{conversation_id}", headers=headers)


class TestTheGuard:
    async def test_an_unauthenticated_call_deletes_nothing(self, client, prod_token, store) -> None:
        await _write(store, CONVERSATION, "befund")
        assert _delete(client, token=None).status_code == 403
        assert _keys(store, CONVERSATION) != []


class TestTheDeletion:
    async def test_the_conversations_files_are_gone(self, client, prod_token, store) -> None:
        await _write(store, CONVERSATION, "befund")
        await _write(store, CONVERSATION, "aktenvermerk")

        response = _delete(client)

        assert response.status_code == 204
        assert response.content == b""
        assert _keys(store, CONVERSATION) == []

    async def test_the_conversations_tool_results_are_gone(self, client, prod_token, store, monkeypatch) -> None:
        from agent.tools.execute import tool_data

        monkeypatch.setattr(tool_data.project_context, "get_conversation_id_from_context", lambda: CONVERSATION)
        line = await tool_data.keep_tool_data(
            tool_data.ToolData(tool="ifc_query", operation="schedule", about="Raumdaten aus dem Modell", content={})
        )
        assert line.startswith("Full result (")

        assert _delete(client).status_code == 204

        left = store.search(tool_data.data_namespace(CONVERSATION))
        assert [(item.key, item.value) for item in left] == [(tool_data.ERASED_KEY, {"erased": True})]
        assert store.search(("conversation", CONVERSATION, "scratch"), limit=10) == []

    async def test_another_conversations_working_directory_stands(self, client, prod_token, store) -> None:
        await _write(store, CONVERSATION, "befund")
        await _write(store, OTHER, "befund")

        assert _delete(client).status_code == 204

        assert _keys(store, CONVERSATION) == []
        assert _keys(store, OTHER) == [f"{DRAFT_ROOT}befund.md"]

    async def test_an_id_that_climbs_out_deletes_nothing(self, client, prod_token, store) -> None:
        await _write(store, OTHER, "befund")

        assert _delete(client, f"x..{OTHER}").status_code == 400
        assert _keys(store, OTHER) == [f"{DRAFT_ROOT}befund.md"]

    async def test_deleting_twice_answers_the_same(self, client, prod_token, store) -> None:
        await _write(store, CONVERSATION, "befund")

        assert _delete(client).status_code == 204
        assert _delete(client).status_code == 204
        assert _keys(store, CONVERSATION) == []

    def test_a_store_failure_is_a_500_not_a_silent_204(self, client, prod_token, monkeypatch) -> None:

        async def _explode(conversation_id: str, dsn: str | None = None) -> int:
            raise RuntimeError("store is down")

        monkeypatch.setattr("agent.turn.conversation_erasure.delete_conversation_drafts", _explode)
        assert _delete(client).status_code == 500


class TestTheProjectPurge:
    @pytest.fixture(autouse=True)
    def _no_checkpoints(self, monkeypatch) -> None:
        monkeypatch.delenv("CHECKPOINT_DB", raising=False)

    @staticmethod
    def _purge(client: TestClient, *conversations: str):
        return client.post(
            "/v1/maintenance/purge-project-resources",
            json={"collection_name": None, "conversation_ids": list(conversations)},
            headers={"x-internal-token": _TOKEN},
        )

    async def test_the_files_of_the_projects_chats_are_gone_and_no_others(self, client, prod_token, store) -> None:
        for conversation in (CONVERSATION, "conv-cleanup-3", OTHER):
            await _write(store, conversation, "befund")

        assert self._purge(client, CONVERSATION, "conv-cleanup-3").json()["status"] == "ok"

        assert _keys(store, CONVERSATION) == _keys(store, "conv-cleanup-3") == []
        assert _keys(store, OTHER) == [f"{DRAFT_ROOT}befund.md"]

    async def test_a_store_that_is_down_stops_the_purge(self, client, prod_token, monkeypatch) -> None:
        async def _down(dsn: str | None = None) -> InMemoryStore:
            raise RuntimeError("store is down")

        monkeypatch.setattr(draft_store, "get_draft_store", _down)
        with pytest.raises(RuntimeError, match="store is down"):
            self._purge(client, CONVERSATION)

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Any

import pytest
from langchain_core.messages import AIMessage

ROOT = next(path for path in Path(__file__).resolve().parents if (path / "Taskfile.yml").is_file())
FOLDER_CARDS_SCHEMA = ROOT / "apps/workspace/tests/fixtures/folder-cards.schema.json"


_POSTGRES = os.environ.get("TEST_POSTGRES_URL")
_BACKENDS = [
    "sqlite",
    pytest.param("postgres", marks=pytest.mark.skipif(not _POSTGRES, reason="TEST_POSTGRES_URL not set")),
]
_BUILDER_TABLES = ("folder_card_queue", "folder_card_collections", "folder_card_usage", "folder_card_manifests")


def _database_url(backend: str, tmp_path: Path) -> str:
    from sqlalchemy import text

    from agent.knowledge import document_metadata_store as store
    from agent.knowledge.folder_cards import queue

    if backend == "sqlite":
        return f"sqlite:///{tmp_path / 'agent.db'}"
    engine = store.DocumentMetadataStore._get_or_create_sync_engine(_POSTGRES)
    with engine.begin() as conn:
        for table in _BUILDER_TABLES:
            conn.execute(text(f"DROP TABLE IF EXISTS {table}"))
    queue._ensured.discard(_POSTGRES)
    return _POSTGRES


@pytest.fixture(params=_BACKENDS)
def database_url(request, tmp_path):
    return _database_url(request.param, tmp_path)


@pytest.fixture(params=_BACKENDS)
def agent_db(request, tmp_path, monkeypatch, folder_cards_flag):
    from sqlalchemy import text

    from agent.knowledge import factory
    from agent.knowledge.document_metadata_store import DocumentMetadataStore

    previous = factory._document_metadata_store
    url = _database_url(request.param, tmp_path)
    if request.param == "postgres":
        with DocumentMetadataStore._get_or_create_sync_engine(url).begin() as conn:
            conn.execute(text("DROP TABLE IF EXISTS document_metadata"))
    DocumentMetadataStore._tables_initialized.discard(url)
    factory.configure_summary_db(url)
    folder_cards_flag.on("org_1")
    from agent.knowledge.folder_cards import queue

    queue.remember_collection("proj", "org_1")
    yield url
    folder_cards_flag.reset()
    factory._document_metadata_store = previous


class FolderCardsFlag:
    def __init__(self, monkeypatch) -> None:
        from agent.knowledge.folder_cards import gate

        self.enabled: set[str] = set()
        self.asked: list[str] = []
        self._gate = gate
        gate.forget()
        monkeypatch.setattr(gate, "_fetch", self._answer)

    def _answer(self, organization_id: str) -> bool:
        self.asked.append(organization_id)
        return organization_id in self.enabled

    def on(self, organization_id: str) -> None:
        self.enabled.add(organization_id)
        self._gate.forget()

    def off(self, organization_id: str) -> None:
        self.enabled.discard(organization_id)
        self._gate.forget()

    def reset(self) -> None:
        self._gate.forget()


@pytest.fixture
def folder_cards_flag(monkeypatch) -> FolderCardsFlag:
    return FolderCardsFlag(monkeypatch)


@pytest.fixture
def folder_cards_schema() -> dict[str, Any]:
    return json.loads(FOLDER_CARDS_SCHEMA.read_text(encoding="utf-8"))


@dataclass
class FakeBff:
    folders: set[tuple[str, str]] = field(default_factory=set)
    cards: dict[tuple[str, str], dict[str, Any]] = field(default_factory=dict)
    descriptions: dict[tuple[str, str], str] = field(default_factory=dict)
    puts: list[dict[str, Any]] = field(default_factory=list)
    deletes: list[tuple[str, str]] = field(default_factory=list)
    points: list[tuple[str, str, str, Any]] = field(default_factory=list)

    def put_card(self, body: dict[str, Any]) -> bool:
        key = (body["collection"], body["folder_path"])
        if key not in self.folders:
            return False
        self.puts.append(body)
        self.cards[key] = dict(body)
        return True

    def get_cards(self, organization_id: str, collection: str, *, timeout: float = 0) -> dict[str, dict[str, Any]]:
        return {
            path: {**card, "folder_description": self.descriptions.get((collection, path)), "generated_at": None}
            for (name, path), card in self.cards.items()
            if name == collection and card["organization_id"] == organization_id and (name, path) in self.folders
        }

    def read_collection(
        self, organization_id: str, collection: str, *, timeout: float = 0
    ) -> tuple[dict[str, dict[str, Any]], dict[str, str], set[str]]:
        described = {path: text for (name, path), text in self.descriptions.items() if name == collection and text}
        owned = {path for name, path in self.folders if name == collection}
        return self.get_cards(organization_id, collection, timeout=timeout), described, owned

    def rename(self, collection: str, before: str, after: str) -> None:
        self.folders ^= {(collection, before), (collection, after)}
        self.cards[(collection, after)] = {**self.cards.pop((collection, before)), "folder_path": after}

    def drop_point(self, collection: str, folder_path: str) -> bool:
        self.points.append(("delete", collection, folder_path, None))
        return True

    def delete_card(self, organization_id: str, collection: str, folder_path: str) -> bool:
        self.deletes.append((collection, folder_path))
        return self.cards.pop((collection, folder_path), None) is not None


@pytest.fixture
def bff(monkeypatch) -> FakeBff:
    from agent.knowledge.folder_cards import client

    fake = FakeBff()
    monkeypatch.setattr(client, "put_card", fake.put_card)
    monkeypatch.setattr(client, "get_cards", fake.get_cards)
    monkeypatch.setattr(client, "read_collection", fake.read_collection)
    monkeypatch.setattr(client, "delete_card", fake.delete_card)
    from agent.knowledge.folder_cards import worker

    monkeypatch.setattr(
        worker,
        "_publish_point",
        lambda collection, card: fake.points.append(("put", collection, card["folder_path"], card)),
    )
    monkeypatch.setattr(
        worker,
        "_restamp_point",
        lambda collection, path, status: fake.points.append(("status", collection, path, status)),
    )
    monkeypatch.setattr(worker, "_drop_point", fake.drop_point)
    return fake


class FakeModel:
    model_name = "test/summary-model"

    def __init__(self, reply=None) -> None:
        self.calls: list[str] = []
        self.reply = reply or (lambda prompt: {"abstract": "Ein Ordner.", "key_facts": []})
        self.bound: list[dict[str, Any]] = []

    def bind(self, **kwargs):
        self.bound.append(kwargs)
        return self

    async def ainvoke(self, messages):
        prompt = messages[-1].content
        self.calls.append(prompt)
        return AIMessage(
            content=json.dumps(self.reply(prompt), ensure_ascii=False),
            response_metadata={
                "token_usage": {"prompt_tokens": 1000, "completion_tokens": 100, "total_tokens": 1100},
                "model_name": self.model_name,
                "finish_reason": "stop",
            },
        )

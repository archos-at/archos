from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

import pytest
from langgraph.store.memory import InMemoryStore

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.tools.documents import draft_store
from agent.tools.documents import filing_door
from agent.tools.documents import register as filing_tools
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend

DRAFT = f"{DRAFT_ROOT}aktenvermerk.md"
BODY = "# Aktenvermerk – Fluchtweg\n\nDie Länge beträgt 42 m.\n"
SECRET = "filing-test-secret"  # noqa: S105 - test fixture value  # pragma: allowlist secret
CONVERSATION = "conv-1"
PROJECT = "3f8b0d2e-0000-4000-8000-000000000001"


def envelope(payload: dict[str, Any]) -> tuple[str, str]:
    raw = json.dumps(payload)
    header = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    signature = hmac.new(SECRET.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()
    return header, signature


ENVELOPE_HEADER, ENVELOPE_SIG = envelope(
    {
        "organizationId": "org_1",
        "userId": "user_1",
        "projectId": PROJECT,
        "conversationId": CONVERSATION,
        "issuedAt": 1_757_500_000_000,
    }
)


class _Metadata:
    def __init__(self, headers: dict[str, str]) -> None:
        self.headers = headers


class _Context:
    def __init__(self, headers: dict[str, str], conversation_id: str | None) -> None:
        self.metadata = _Metadata(headers)
        self.conversation_id = conversation_id


@pytest.fixture
def registry() -> Any:
    bound = CardRegistry()
    token = set_card_registry(bound)
    yield bound
    reset_card_registry(token)


def _draft_cards(registry: CardRegistry) -> list[dict[str, Any]]:
    return [card for card in registry.snapshot() if card["type"] == "document_draft"]


@pytest.fixture(autouse=True)
def _one_store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    store = InMemoryStore()

    async def _backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=store, conversation_id=conversation_id)

    monkeypatch.setattr(draft_store, "get_draft_backend", _backend)
    monkeypatch.setattr(filing_tools, "get_draft_backend", _backend)
    monkeypatch.setattr(filing_door, "get_draft_backend", _backend)
    return store


@pytest.fixture(autouse=True)
def _context(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    _bind_context(
        monkeypatch,
        headers={
            "x-project-id": PROJECT,
            "x-request-context": ENVELOPE_HEADER,
            "x-request-context-sig": ENVELOPE_SIG,
        },
        conversation_id=CONVERSATION,
    )


def _bind_context(monkeypatch: pytest.MonkeyPatch, *, headers: dict[str, str], conversation_id: str | None) -> None:
    from nat.plugin_api import Context

    context = _Context(headers, conversation_id)
    monkeypatch.setattr(Context, "get", staticmethod(lambda: context))


async def _write(store: InMemoryStore, text: str = BODY) -> None:
    backend = DraftBackend(store=store, conversation_id=CONVERSATION)
    result = await backend.awrite(DRAFT, text)
    assert result.error is None


async def _edit(store: InMemoryStore, old: str, new: str) -> None:
    backend = DraftBackend(store=store, conversation_id=CONVERSATION)
    result = await backend.aedit(DRAFT, old, new)
    assert result.error is None


def _stored(store: InMemoryStore) -> dict:
    item = store.get(draft_store.draft_namespace(CONVERSATION), DRAFT)
    assert item is not None
    return item.value

from __future__ import annotations

from typing import Any

import pytest
from langgraph.store.memory import InMemoryStore

from agent.tools.documents.draft_store import FILED_DOCUMENT_KEY
from agent.tools.documents.draft_store import FILED_HASH_KEY
from agent.tools.documents.draft_store import FILED_VERSION_KEY
from agent.tools.documents.draft_store import DraftBackend
from agent.turn import subject_document
from agent.turn.payload import SubjectVersion

from .conftest import CONVERSATION

SUBJECT = SubjectVersion(document_id="doc-1", version_id="ver-1", state="draft")
BODY: dict[str, Any] = {
    "documentId": "doc-1",
    "versionId": "ver-1",
    "state": "draft",
    "contentHash": "hash-1",
    "filename": "piloti/doc-1/befund.md",
    "displayName": "Befund Fluchtwege",
    "content": "# Befund\n\nAbschnitt 3: GK 4.\n",
}


@pytest.fixture(autouse=True)
def _subject_store(_one_store: InMemoryStore, monkeypatch: pytest.MonkeyPatch) -> None:
    async def _backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=_one_store, conversation_id=conversation_id)

    monkeypatch.setattr(subject_document, "get_draft_backend", _backend)


async def test_the_draft_of_the_subject_carries_the_filing_the_route_updates(monkeypatch, _one_store) -> None:
    monkeypatch.setattr(subject_document, "get_document_version_content", lambda *_: dict(BODY))
    step = await subject_document.load_subject_document(SUBJECT, conversation_id=CONVERSATION, organization_id="org_1")

    usage = await DraftBackend(store=_one_store, conversation_id=CONVERSATION).ausage(step.detail["path"])

    assert usage.filing[FILED_DOCUMENT_KEY] == "doc-1"
    assert usage.filing[FILED_VERSION_KEY] == "ver-1"
    assert usage.filing[FILED_HASH_KEY] == "hash-1"

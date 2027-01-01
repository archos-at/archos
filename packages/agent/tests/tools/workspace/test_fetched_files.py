from __future__ import annotations

import base64
import json

import pytest
from langgraph.store.memory import InMemoryStore

from agent import project_context
from agent.tools.documents import draft_store
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.register import run_present_draft
from agent.tools.execute import tool_data
from agent.tools.workspace import register as workspace

from .test_workspace_cards import registry  # noqa: F401
from .test_workspace_cards import server  # noqa: F401

PDF = b"%PDF-1.7 plan"
CONVERSATION = "s_0c2f9d5e_7d2b_4e55_a5a0_9f0b9d1c2e3f"


def answered(file_name: str) -> str:
    blob = base64.b64encode(PDF).decode("ascii")
    uri = f"workspace://operation/plan-drawing-pdf/{file_name}"
    result = {
        "content": [
            {"type": "text", "text": "Returned application/pdf as the attached resource."},
            {"type": "resource", "resource": {"uri": uri, "mimeType": "application/pdf", "blob": blob}},
        ]
    }
    return json.dumps({"jsonrpc": "2.0", "id": 1, "result": result})


@pytest.fixture
def drafts(monkeypatch: pytest.MonkeyPatch) -> DraftBackend:
    backend = DraftBackend(store=InMemoryStore(), conversation_id=CONVERSATION)

    async def held(_conversation_id: str) -> DraftBackend:
        return backend

    async def kept(_conversation_id: str) -> bool:
        return False

    monkeypatch.setattr(draft_store, "get_draft_backend", held)
    monkeypatch.setattr("agent.tools.documents.register.get_draft_backend", held)
    monkeypatch.setattr(tool_data, "is_erased", kept)
    monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: CONVERSATION)
    return backend


async def test_a_file_a_call_answers_can_be_shown_to_the_person(server, registry, drafts) -> None:  # noqa: F811
    server.append(answered("Gr%C3%B6%C3%9Fe%20EG.pdf"))

    text = await workspace.run_call("document-read", {"how": "drawings-pdf", "id": "d"})

    path = "/drafts/fetched/Größe EG.pdf"
    assert path in text and "unseen by the person" in text and "attached" not in text
    assert "Shown to the person" in await run_present_draft(path)
    (card,) = registry.snapshot()
    assert (card["path"], card["bytes"]) == (path, len(PDF))


async def test_a_name_cannot_leave_the_folder(server, drafts) -> None:  # noqa: F811
    server.append(answered("..%2F..%2FBericht.pdf"))

    text = await workspace.run_call("document-read", {"how": "drawings-pdf", "id": "d"})

    assert "/drafts/fetched/____Bericht.pdf" in text


async def test_without_a_working_directory_it_says_that_nobody_got_the_file(server, drafts, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: None)
    server.append(answered("EG.pdf"))

    text = await workspace.run_call("document-read", {"how": "drawings-pdf", "id": "d"})

    assert "The person did not get it" in text and "attached" not in text

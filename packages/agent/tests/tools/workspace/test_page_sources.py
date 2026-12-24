from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from langchain_core.tools import StructuredTool

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common import bff_http
from agent.tools.execute.code_tools import CodeTools
from agent.tools.workspace import register as workspace

from .test_workspace_cards import Server
from .test_workspace_cards import structured_answer
from .test_workspace_client import SECRET
from .test_workspace_client import bind
from .test_workspace_client import turn_of

PAGE_ID = str(uuid.uuid4())
DOCUMENT_ID = str(uuid.uuid4())
QUOTE = "Die Fluchtweglänge beträgt 38 m."
CITED = f':cite[Konzept, S. 2]{{document="{DOCUMENT_ID}" page="2" quote="{QUOTE}"}}'
UNQUOTED = f':cite[Konzept, S. 2]{{document="{DOCUMENT_ID}" page="2"}}'
CLAIM = "Der Fluchtweg ist nicht länger als 38 m."
SAVED = structured_answer({"saved": {"id": PAGE_ID, "standing": "agent_edit"}, "leftOut": []}, "Done")


def _refused(*quotes: str) -> str:
    problem = {"status": 422, "code": "UNPROCESSABLE", "details": {"reason": "quote_absent", "quotes": list(quotes)}}
    return structured_answer({"problem": problem}, "Not run", is_error=True)


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> Server:
    fake = Server()
    monkeypatch.setattr(bff_http._opener, "open", fake.open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return fake


@pytest.fixture(autouse=True)
def passages():
    registry = SourceRegistry()
    entry = SourceEntry(
        citation_key="Konzept.pdf, p.2", title="Konzept.pdf", shelf="project", document_id=DOCUMENT_ID, chunk_text=QUOTE
    )
    assert registry.add_passage(entry) == "S1"
    token = set_session_registry(registry)
    yield
    reset_session_registry(token)


def _sent(server: Server) -> list[dict[str, Any]]:
    calls = [json.loads(request.data) for request in server.requests if request.full_url.endswith("/api/mcp")]
    return [call["params"]["arguments"] for call in calls]


async def test_a_new_page_carries_the_sources_of_the_turn(server) -> None:
    server.append(SAVED)

    await workspace.run_call("document-upload", {"as": "page", "title": "Notiz", "markdown": f"{CLAIM} [S1]"})

    assert _sent(server)[0]["input"] == {"as": "page", "title": "Notiz", "markdown": f"{CLAIM} {CITED}"}


@pytest.mark.parametrize("slotted", [False, True])
async def test_an_edit_carries_them_in_what_it_writes_and_leaves_what_it_looks_for(server, slotted) -> None:
    server.append(SAVED)

    def body(cited: str, looked_for: str) -> dict[str, Any]:
        written = {
            "edits": [{"oldText": looked_for, "newText": f"{CLAIM} {cited}"}],
            "insert": [{"markdown": f"{CLAIM} {cited}", "position": "end"}],
        }
        return {"params": {"id": PAGE_ID}, "body": written} if slotted else {"id": PAGE_ID, **written}

    await workspace.run_call("document-version-change", {"act": "edit-page", **body("[S1]", "alt [S1]")})

    assert _sent(server)[0]["input"] == {"act": "edit-page", **body(CITED, "alt [S1]")}


async def test_the_whole_text_carries_them(server) -> None:
    server.append(SAVED)

    await workspace.run_call(
        "document-version-change", {"act": "edit-page", "id": PAGE_ID, "wholeText": f"{CLAIM} [S1]"}
    )

    assert _sent(server)[0]["input"]["wholeText"] == f"{CLAIM} {CITED}"


async def test_another_operation_and_a_text_without_ids_go_as_the_model_wrote_them(server) -> None:
    server.extend([SAVED, SAVED])
    page = {"as": "page", "title": "Notiz", "markdown": "Ohne Quelle. `[S1]`"}
    note = {"projectId": "p1", "title": "Notiz [S1]", "description": "Text [S1]", "markdown": "[S1]"}

    await workspace.run_call("document-upload", page)
    await workspace.run_call("task-add", note)

    assert [call["input"] for call in _sent(server)] == [page, note]


async def test_a_quote_the_document_does_not_print_is_left_out_and_the_page_still_written(server) -> None:
    server.extend([_refused(QUOTE), SAVED])

    text = await workspace.run_call(
        "document-upload", {"as": "page", "title": "Notiz", "markdown": f"{CLAIM} [S1]", "idempotencyKey": "k"}
    )

    first, second = (call["input"] for call in _sent(server))
    assert (first["markdown"], second["markdown"]) == (f"{CLAIM} {CITED}", f"{CLAIM} {UNQUOTED}")
    assert first["idempotencyKey"] != second["idempotencyKey"]
    assert "Done" in str(text)


async def test_a_page_written_by_a_script_of_the_turn_carries_them_too(server) -> None:
    server.append(SAVED)
    tool = StructuredTool.from_function(coroutine=workspace.call_operation, name="call_operation", description="x")
    page = {"as": "page", "title": "Notiz", "markdown": f"{CLAIM} [S1]"}

    answer = await CodeTools({"call_operation": tool}, "c1").call(
        "call_operation", {"name": "document-upload", "input": page}
    )

    assert answer["ok"] and _sent(server)[0]["input"]["markdown"] == f"{CLAIM} {CITED}"


async def test_a_quote_the_model_wrote_itself_is_its_own_to_mend(server) -> None:
    server.append(_refused("höchstens 40 m"))

    text = await workspace.run_call("document-upload", {"as": "page", "title": "Notiz", "markdown": f"{CLAIM} [S1]"})

    assert len(_sent(server)) == 1
    assert "Not run" in str(text)

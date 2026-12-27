from __future__ import annotations

from typing import Any

import knowledge_layer.view_image as view
import pytest
from langgraph.store.memory import InMemoryStore

from agent.common import bff_http
from agent.common.focus_file import set_turn_intent
from agent.common.stored_file import StoredFile
from agent.tools.canvas.calls import DOCUMENT_GONE
from agent.tools.canvas.calls import Refused
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.drawings.sheet_source import load_sheet
from agent.tools.drawings.source import load_site
from agent.tools.execute import run
from agent.tools.look import resolve
from agent.tools.look.register import run_look

CHAT = "s_conv_1"
PLAN = "EG bewilligt.dxf"
DOCUMENT = "52fd80a8-0000-4000-8000-00000000000a"

SAYS = {"still_reading": "still being read", "unread": "could not be read", "held": "held back"}


@pytest.fixture(autouse=True)
def fresh_upload(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "token")
    monkeypatch.setattr(view, "_corpus_file", lambda _name: None)
    monkeypatch.setattr(resolve, "probe_collections", lambda: ["proj_1", CHAT])
    set_turn_intent(file_name=PLAN, shelf="session", document_id=DOCUMENT)
    yield
    set_turn_intent()


def _app_answers(monkeypatch: pytest.MonkeyPatch, reason: str | None) -> None:
    def refuse(_path: str, *, query: dict[str, Any], **_: Any) -> Any:
        known = reason is not None and query["collection"] == CHAT
        details = {"details": {"reason": reason}} if known else {}
        raise bff_http.BffRefusedError("refused", status=404, body={"code": "NOT_FOUND", **details})

    monkeypatch.setattr(bff_http, "get_json", refuse)


async def _script_reads(monkeypatch: pytest.MonkeyPatch, document: str) -> str:
    monkeypatch.setattr(run, "_headers", dict)
    with pytest.raises(run._Refusal) as refusal:
        await run._inputs(DraftBackend(store=InMemoryStore(), conversation_id="conv"), [document])
    return str(refusal.value)


@pytest.mark.parametrize("reason", SAYS)
@pytest.mark.parametrize("document", [PLAN, DOCUMENT])
async def test_a_script_is_told_why_the_upload_cannot_be_read(monkeypatch, reason: str, document: str) -> None:
    _app_answers(monkeypatch, reason)

    said = await _script_reads(monkeypatch, document)

    assert SAYS[reason] in said and PLAN in said and "Tell the person" in said
    assert "base-corpus" not in said


async def test_the_measuring_tools_and_a_look_say_the_same(monkeypatch) -> None:
    _app_answers(monkeypatch, "still_reading")

    for said in (await load_site(PLAN), await load_sheet(PLAN, 1), await run_look(PLAN, 1)):
        assert isinstance(said, str) and SAYS["still_reading"] in said and "base-corpus" not in said


async def test_an_upload_that_is_not_the_open_file_is_named_too(monkeypatch) -> None:
    set_turn_intent()
    _app_answers(monkeypatch, "still_reading")

    async def gone(_target: Any) -> dict[str, Any]:
        raise Refused(DOCUMENT_GONE, "not_found")

    monkeypatch.setattr(resolve, "list_marks", gone)

    for document in (PLAN, DOCUMENT):
        assert SAYS["still_reading"] in await resolve.resolve_document(document)


async def test_a_file_this_chat_cannot_open_is_not_called_base_corpus(monkeypatch) -> None:
    _app_answers(monkeypatch, None)

    said = await _script_reads(monkeypatch, PLAN)

    assert said.startswith("Not found") and PLAN in said


async def test_an_open_base_corpus_file_is_still_told_apart(monkeypatch) -> None:
    _app_answers(monkeypatch, None)
    monkeypatch.setattr(view, "_corpus_file", lambda _name: StoredFile("platform", "a-base-corpus-file"))

    assert "is a base-corpus document" in await _script_reads(monkeypatch, PLAN)


async def test_an_upload_replaced_after_it_was_listed_is_told_apart_as_well(monkeypatch) -> None:
    _app_answers(monkeypatch, "still_reading")

    async def listed(_name: str) -> resolve.Resolved:
        return resolve.Resolved(PLAN, CHAT)

    monkeypatch.setattr(run, "resolve_document", listed)

    assert SAYS["still_reading"] in await _script_reads(monkeypatch, PLAN)

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from agent.common import bff_http
from agent.common import files_contract
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import locate_stored_file
from agent.common.version_ref import VersionSelector
from agent.knowledge import session_texts
from tests.file_service_fakes import install as install_file_service

CONVERSATION = "s_7d3c1f0a_4b7e_4c58_9a51_0c2f6a1b9e11"
CHAT_HOMES = json.loads(
    (Path(__file__).resolve().parents[4] / "apps/workspace/tests/fixtures/chat-homes.json").read_text(encoding="utf-8")
)["homes"]


@pytest.fixture
def service(monkeypatch):
    return install_file_service(monkeypatch)


@pytest.fixture
def turn(monkeypatch):
    def enter(conversation_id: str | None = CONVERSATION, organization_id: str | None = "org-1") -> None:
        monkeypatch.setattr("nat.plugin_api.Context.get", lambda: SimpleNamespace(conversation_id=conversation_id))
        monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: organization_id)

    enter()
    return enter


def test_a_fetched_text_is_stored_in_the_home_of_its_chat_and_declared_searchable_in_its_scope(service, turn):
    kept = session_texts.keep("§ 1 Scope", "RIS_Gesetz_NOR1.txt", "https://www.ris.bka.gv.at/d")

    assert kept == "RIS_Gesetz_NOR1.txt"
    ((organization, document_id, declared),) = service.declarations
    assert organization == "org-1"
    assert document_id == session_texts.document_id(CONVERSATION, "RIS_Gesetz_NOR1.txt")
    assert (declared.scope, declared.name, declared.wanted) == (
        CONVERSATION,
        "RIS_Gesetz_NOR1.txt",
        "searchable",
    )
    assert (
        declared.reading.screening == files_contract.ScreeningOff(check="off") and declared.reading.priority == "normal"
    )
    stored = service.files[declared.file]
    assert (stored.organization_id, stored.home, stored.media) == ("org-1", f"chat.{CONVERSATION}", "text/plain")
    assert stored.content == b"Source: https://www.ris.bka.gv.at/d\n\n\xc2\xa7 1 Scope"


def test_the_same_text_again_is_the_same_file_and_other_words_a_new_file_of_the_same_document(service, turn):
    session_texts.keep("§ 1 Scope", "law.txt", "https://example.org/a")
    session_texts.keep("§ 1 Scope", "law.txt", "https://example.org/a")
    session_texts.keep("§ 1 Scope, amended", "law.txt", "https://example.org/a")

    documents = {document_id for _organization, document_id, _declared in service.declarations}
    files = [declared.file for _organization, _document, declared in service.declarations]
    assert len(documents) == 1
    assert files[0] == files[1] != files[2]


@pytest.mark.parametrize(("conversation_id", "organization_id"), [(None, "org-1"), (CONVERSATION, None)])
def test_outside_a_chat_of_an_organisation_nothing_is_kept(service, turn, conversation_id, organization_id):
    turn(conversation_id, organization_id)

    assert session_texts.keep("§ 1", "law.txt", "https://example.org/a") is None
    assert service.files == {} and service.declarations == []


@pytest.mark.parametrize(("conversation_id", "home"), CHAT_HOMES.items())
def test_a_text_is_filed_in_the_home_a_deleted_chat_forgets(conversation_id, home):
    assert session_texts.chat_home(conversation_id) == home


SCOPE = CONVERSATION


@pytest.fixture
def app_without_the_document(monkeypatch):
    def refuse(*_args, **_kwargs):
        raise bff_http.BffRefusedError("Document not found", status=404, body={"code": "NOT_FOUND"})

    monkeypatch.setattr(bff_http, "get_json", refuse)


def test_a_kept_text_is_found_again_although_the_app_has_no_document_of_it(service, turn, app_without_the_document):
    session_texts.keep("§ 1 Scope", "law.txt", "https://example.org/a")
    kept = session_texts.document_id(SCOPE, "law.txt")

    found = locate_stored_file(SCOPE, "law.txt", {}, document_id=kept)

    assert (found.organization_id, found.document_id) == ("org-1", kept)
    assert service.files[found.file_id].content.endswith("§ 1 Scope".encode())


@pytest.mark.parametrize(
    ("scope", "document_id", "version", "reason"),
    [
        (SCOPE, "0b0d6f5e-7a53-4a37-8c0e-5d0d7f2f9c44", None, "refused"),
        ("s_another-chat", session_texts.document_id("s_another-chat", "law.txt"), None, "refused"),
        (SCOPE, session_texts.document_id(SCOPE, "law.txt"), VersionSelector("v2"), "no_such_version"),
        (SCOPE, session_texts.document_id(SCOPE, "never-kept.txt"), None, "refused"),
    ],
)
def test_only_the_text_this_chat_kept_is_found_so(
    service, turn, app_without_the_document, scope, document_id, version, reason
):
    session_texts.keep("§ 1 Scope", "law.txt", "https://example.org/a")

    with pytest.raises(StoredFileUnavailable) as refused:
        locate_stored_file(scope, "law.txt", {}, document_id=document_id, version=version)

    assert refused.value.reason == reason

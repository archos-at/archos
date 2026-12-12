from __future__ import annotations

from types import SimpleNamespace

import pytest

from agent.common import files_contract
from agent.knowledge import session_texts
from tests.file_service_fakes import install as install_file_service

CONVERSATION = "7d3c1f0a-4b7e-4c58-9a51-0c2f6a1b9e11"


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
    assert document_id == session_texts.document_id(f"s_{CONVERSATION}", "RIS_Gesetz_NOR1.txt")
    assert (declared.scope, declared.name, declared.wanted) == (
        f"s_{CONVERSATION}",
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


def test_a_home_holds_only_what_the_service_takes_in_a_home():
    assert session_texts.chat_home("s_abc/def ghi") == "chat.abc_def_ghi"
    assert len(session_texts.chat_home("s_" + "x" * 400)) == 200

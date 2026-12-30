from types import SimpleNamespace

import pytest
from langchain_core.messages import ToolMessage

from agent.citations.entries import SourceEntry
from agent.common.file_access import note_opened
from agent.common.file_access import noting_unopened
from agent.common.stored_file import StoredFileUnavailable
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import with_facts
from agent.core.not_read import files_not_read
from agent.knowledge.turn_inventory import set_turn_documents


@pytest.fixture(autouse=True)
def no_documents():
    set_turn_documents(())
    yield
    set_turn_documents(())


def _tried(*tries: tuple[str, str]) -> ToolMessage:
    return ToolMessage(content="", tool_call_id="t", artifact=with_facts(None, ToolFacts(file_access=list(tries))))


def _source(name: str, **fields) -> SourceEntry:
    return SourceEntry(citation_key=f"{name}, p.1", source_type="knowledge_layer", **fields)


def _document(name: str, document_id: str, not_read: int) -> SimpleNamespace:
    return SimpleNamespace(
        file_name=name, document_id=document_id, collection="p1", coverage={"pages": 9, "not_read": not_read}
    )


def test_a_file_that_would_not_open_is_named_with_its_reason():
    assert files_not_read([_tried(("Statik.pdf", "too_large"))], []) == [
        {"file_name": "Statik.pdf", "reason": "too_large"}
    ]


@pytest.mark.parametrize("tries", [("not_reached", ""), ("", "too_large")])
def test_a_file_that_opened_on_any_try_was_read(tries):
    assert files_not_read([_tried(("Statik.pdf", reason)) for reason in tries], []) is None


def test_the_last_refusal_counts():
    tried = [_tried(("Statik.pdf", "not_reached")), _tried(("Statik.pdf", "missing"))]
    assert files_not_read(tried, []) == [{"file_name": "Statik.pdf", "reason": "missing"}]


def test_a_file_the_answer_has_passages_from_is_not_named_as_unopened():
    assert files_not_read([_tried(("Statik.pdf", "too_large"))], [_source("Statik.pdf")]) is None


def test_an_attachment_still_being_read_is_named_until_it_opens():
    assert files_not_read([], [], ["Plan.pdf"]) == [{"file_name": "Plan.pdf", "reason": "still_reading"}]
    assert files_not_read([_tried(("Plan.pdf", ""))], [], ["Plan.pdf"]) is None


def test_unread_pages_are_told_of_the_documents_drawn_on_only():
    set_turn_documents([_document("Bescheid.pdf", "d1", 3), _document("Brief.pdf", "d2", 4)])
    assert files_not_read([], [_source("Bescheid.pdf", document_id="d1")]) == [
        {"file_name": "Bescheid.pdf", "reason": "pages", "pages": 3}
    ]


def test_a_document_read_in_full_is_not_named():
    set_turn_documents([_document("Bescheid.pdf", "d1", 0)])
    assert files_not_read([], [_source("Bescheid.pdf", document_id="d1")]) is None


@pytest.mark.parametrize(("reason", "noted"), [("too_large", "too_large"), ("unreachable", "not_reached")])
def test_a_refusal_about_the_file_is_noted(reason, noted):
    with collecting_facts() as facts:
        with pytest.raises(StoredFileUnavailable), noting_unopened("Statik.pdf"):
            raise StoredFileUnavailable(reason)
        note_opened("Plan.pdf")
    assert facts.file_access == [("Statik.pdf", noted), ("Plan.pdf", "")]


def test_a_refused_permission_says_nothing_about_the_file():
    with collecting_facts() as facts, pytest.raises(StoredFileUnavailable), noting_unopened("Gehalt.pdf"):
        raise StoredFileUnavailable("refused")
    assert facts.file_access == []

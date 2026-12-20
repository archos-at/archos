from __future__ import annotations

from types import SimpleNamespace

import pytest
from agent_testing.passages import passages
from knowledge_layer.search import PASSAGE_MAX_CHARS
from knowledge_layer.search import format_results

from agent.common.door_calls import door_call

DOCUMENT = "f8e5d4ef-0000-4000-8000-000000000001"
LONG = "\n".join(
    f"Zeile {number}: Die Überwachungsmaßnahmen beschränken sich auf das Tragwerk." for number in range(60)
)


@pytest.fixture(autouse=True)
def no_workspace_lookups(monkeypatch):
    from agent.knowledge import factory

    for name in ("get_document_folder_paths", "get_document_doc_classes", "get_document_display_titles"):
        monkeypatch.setattr(factory, name, lambda collection, names, document_ids=None: {})


def _result(content: str = LONG):
    chunk = SimpleNamespace(
        file_name="oib-rl-1-erlaeuterungen.pdf",
        page_number=4,
        content=content,
        content_type=SimpleNamespace(value="text"),
        score=0.8,
        metadata={"collection": "proj_1", "shelf": "project", "document_id": DOCUMENT},
    )
    return SimpleNamespace(success=True, error_message=None, chunks=[chunk])


def test_a_search_cuts_a_long_passage_and_names_the_call_that_reads_all_of_it():
    [passage] = passages(format_results(_result(), "Überwachung"))

    assert len(LONG) > PASSAGE_MAX_CHARS and passage.body is not None and len(passage.body) < len(LONG)
    call = door_call("passage-read", document=DOCUMENT, page=4)
    assert passage.notes == (f"(the passage goes on, all of it: {call})",)


def test_a_cut_passage_ends_on_a_whole_word():
    flowing = " ".join(["Rauchschwaden innerhalb des Treppenhauses sicherheitstechnisch"] * 60)
    [passage] = passages(format_results(_result(flowing), "Treppenhaus"))

    assert passage.body is not None and flowing.startswith(passage.body)
    assert flowing[len(passage.body)] == " "


def test_the_read_that_note_names_prints_the_passage_whole():
    [passage] = passages(format_results(_result(), "Überwachung", reading_of="the document, p.4"))

    assert passage.body == LONG
    assert passage.notes == ()

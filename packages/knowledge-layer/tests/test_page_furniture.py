from __future__ import annotations

import uuid

import pytest
from knowledge_layer import vector_store
from knowledge_layer.search import page_furniture as furniture_module
from knowledge_layer.search.grounding_hits import grounding_hits
from knowledge_layer.search.page_furniture import page_furniture
from knowledge_layer.search.page_furniture import quoted_text
from knowledge_layer.vector_store import document_page_texts
from knowledge_layer.vector_store import writes
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import write

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

pytestmark = pytest.mark.filterwarnings("ignore:Payload indexes have no effect:UserWarning")

HEAD = ["Institut für Prüfwesen", "PR-330.1-006/23", "Richtlinie 1 - Erläuterungen"]
FOOT = ["Richtlinie 1 – Erläuterungen Ausgabe Mai 2023"]
BODY = {
    2: "Allgemeines\nDie Bemerkungen werden als konsolidierte Fassung herausgegeben.",
    3: "Zum Aufwand der Fremdüberwachung wird davon ausgegangen, dass er angemessen ist.",
    4: "Ob ein rechtmäßiger Bestand vorliegt, regeln die Länder.",
    5: "Impressum\nMedieninhaber und Herausgeber: das Institut.",
}


def _page(page: int, body: str) -> str:
    return "\n\n".join(["\n\n".join(HEAD), body, FOOT[0], f"Seite {page - 1} von 4"])


PAGES = {page: _page(page, body) for page, body in BODY.items()}


def _chunk(content: str, *, document_id: str, shelf: str = "base", **metadata) -> Chunk:
    return Chunk(
        chunk_id=str(uuid.uuid4()),
        content=content,
        score=0.5,
        file_name="richtlinie-1-erlaeuterungen.pdf",
        page_number=4,
        display_citation="richtlinie-1-erlaeuterungen.pdf, p.4",
        content_type=ContentType.TEXT,
        metadata={"collection": "base_corpus", "document_id": document_id, "shelf": shelf, **metadata},
    )


@pytest.fixture
def stored_pages(monkeypatch):
    reads: list[tuple[str, str]] = []

    def document_page_texts(collection, document_id, limit):
        reads.append((collection, document_id))
        return list(PAGES.values())

    monkeypatch.setattr(vector_store, "document_page_texts", document_page_texts)
    return reads


class TestAQuoteOfAPageCutPage:
    def test_the_running_head_and_the_footer_are_left_out(self, stored_pages):
        chunk = _chunk(PAGES[4], document_id=str(uuid.uuid4()))

        quoted = quoted_text(chunk, page_furniture([chunk]))

        assert quoted == BODY[4]

    def test_a_page_number_line_goes_even_when_the_document_has_no_other_pages(self, monkeypatch):
        monkeypatch.setattr(vector_store, "document_page_texts", lambda *_args: [])
        chunk = _chunk("Erster Satz der Seite.\n\nSeite 2 von 3", document_id=str(uuid.uuid4()))

        assert quoted_text(chunk, page_furniture([chunk])) == "Erster Satz der Seite."

    def test_a_repeated_line_inside_the_page_stays(self, stored_pages):
        body = f"Erster Satz.\n{HEAD[0]}\nLetzter Satz."
        chunk = _chunk(_page(4, body), document_id=str(uuid.uuid4()))

        assert quoted_text(chunk, page_furniture([chunk])) == body

    def test_a_page_that_is_only_its_running_head_keeps_its_text(self, stored_pages):
        bare = _page(6, "")
        chunk = _chunk(bare, document_id=str(uuid.uuid4()))

        assert quoted_text(chunk, page_furniture([chunk])) == bare

    def test_a_clause_cut_passage_is_left_as_stored(self, stored_pages):
        chunk = _chunk(PAGES[4], document_id=str(uuid.uuid4()), chunking="clause", clause_id="2.1")

        assert quoted_text(chunk, page_furniture([chunk])) == PAGES[4]
        assert stored_pages == []

    def test_an_unreadable_document_keeps_its_edges_but_loses_its_page_number(self, monkeypatch):
        def broken(*_args):
            raise ConnectionError("store down")

        monkeypatch.setattr(vector_store, "document_page_texts", broken)
        chunk = _chunk(PAGES[4], document_id=str(uuid.uuid4()))

        quoted = quoted_text(chunk, page_furniture([chunk]))

        assert quoted.startswith(HEAD[0]) and quoted.endswith(FOOT[0])

    def test_the_printed_hit_carries_the_quote_without_its_edges(self, stored_pages, monkeypatch):
        for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
            monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
        chunk = _chunk(PAGES[4], document_id=str(uuid.uuid4()))

        (hit,) = grounding_hits([chunk], whole=True)

        assert hit.body == BODY[4]


class TestReadingADocumentsFurniture:
    def test_a_base_document_is_read_once_per_process(self, stored_pages):
        document_id = str(uuid.uuid4())

        page_furniture([_chunk(PAGES[2], document_id=document_id)])
        page_furniture([_chunk(PAGES[3], document_id=document_id)])

        assert stored_pages == [("base_corpus", document_id)]

    def test_an_office_document_is_read_each_time(self, stored_pages):
        document_id = str(uuid.uuid4())

        page_furniture([_chunk(PAGES[2], document_id=document_id, shelf="project")])
        page_furniture([_chunk(PAGES[3], document_id=document_id, shelf="project")])

        assert stored_pages == [("base_corpus", document_id)] * 2

    def test_a_search_reads_only_base_documents(self, stored_pages):
        office = _chunk(PAGES[2], document_id=str(uuid.uuid4()), shelf="project")

        assert page_furniture([office], base_only=True) == {}
        assert stored_pages == []

    def test_a_failed_read_is_tried_again_next_time(self, monkeypatch):
        calls: list[str] = []

        def flaky(collection, document_id, limit):
            calls.append(document_id)
            if len(calls) == 1:
                raise ConnectionError("store down")
            return list(PAGES.values())

        monkeypatch.setattr(vector_store, "document_page_texts", flaky)
        chunk = _chunk(PAGES[4], document_id=str(uuid.uuid4()))

        page_furniture([chunk])
        furniture = page_furniture([chunk])

        assert len(calls) == 2
        assert furniture_module.furniture_for(chunk, furniture)


class TestTheStoreRead:
    SCOPE = "base_corpus"

    def test_it_answers_the_page_cut_text_of_one_document(self, local_qdrant_store, monkeypatch):
        monkeypatch.setattr(writes, "facts_by_file", lambda scope, names=None, *, document_ids=None: {})
        write(self.SCOPE, [record(PAGES[2], "a.pdf"), record(PAGES[3], "a.pdf", chunking="page")], {"document_id": "a"})
        write(
            self.SCOPE,
            [record("2.1 Klausel\n\nText.", "a.pdf", chunking="clause", clause_id="2.1")],
            {"document_id": "a"},
        )
        write(self.SCOPE, [record("Seite eines anderen Dokuments.", "b.pdf")], {"document_id": "b"})

        assert sorted(document_page_texts(self.SCOPE, "a", 60)) == sorted([PAGES[2], PAGES[3]])

    def test_it_reads_no_more_than_asked(self, local_qdrant_store, monkeypatch):
        monkeypatch.setattr(writes, "facts_by_file", lambda scope, names=None, *, document_ids=None: {})
        write(self.SCOPE, [record(text, "c.pdf") for text in PAGES.values()], {"document_id": "c"})

        assert len(document_page_texts(self.SCOPE, "c", 2)) == 2


class TestConsecutiveHitsOfOnePassage:
    def test_the_first_runs_to_where_the_next_begins_and_drops_no_words(self, stored_pages, monkeypatch):
        for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
            monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
        document_id = str(uuid.uuid4())
        long = "Zu Punkt 3.5.13\n" + "Die Regelung verlangt eine wirksame Brandbekämpfung. " * 60
        opening = "In diesem Zusammenhang sollte auch berücksichtigt werden, dass Fenster frei bleiben."
        first = _chunk(
            f"{long}Feuerwehrzufahrten und Aufstellflächen zu berücksichtigen. {opening}",
            document_id=document_id,
            clause_id="3.5.13",
        )
        second = _chunk(
            f"{opening}\nIm Hinblick auf den Pflanzenwuchs ist ein Monitoring erforderlich.",
            document_id=document_id,
            clause_id="3.5.13",
        )

        hits = grounding_hits([first, second])

        assert hits[0].body.endswith("Feuerwehrzufahrten und Aufstellflächen zu berücksichtigen.")
        assert not hits[0].body_truncated and hits[1].body.startswith(opening)
        assert grounding_hits([first])[0].body_truncated

    def test_a_hit_followed_by_a_piece_that_repeats_none_of_it_prints_whole(self, stored_pages, monkeypatch):
        for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
            monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
        document_id = str(uuid.uuid4())
        text = "Zu Punkt 3.5.13\n" + "Die Regelung verlangt Abstand. " * 120
        first = _chunk(text, document_id=document_id, clause_id="3.5.13")
        second = _chunk("Abbildung 19: Fassadenbegrünung", document_id=document_id, clause_id="3.5.13")

        [hit, _] = grounding_hits([first, second])

        assert not hit.body_truncated and hit.body == text

    def test_the_cut_falls_where_the_next_piece_begins_not_where_its_first_word_does(self, stored_pages, monkeypatch):
        for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
            monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
        document_id = str(uuid.uuid4())
        opening = (
            "Deshalb\nwerden abgestuft mit steigendem Risiko auch steigende Sicherheitsanforderungen an Türen gestellt."
        )
        first = _chunk(
            "Zu Punkt 5.1.3\nDeshalb gilt Tabelle 2a. "
            + "Rauchschwaden innerhalb des Treppenhauses. " * 60
            + "sicherheitstechnisch akzeptiert werden können. Deshalb werden abgestuft mit steigendem"
            + " Risiko auch steigende Sicherheitsanforderungen an Türen",
            document_id=document_id,
            clause_id="5.1.3",
        )
        second = _chunk(opening, document_id=document_id, clause_id="5.1.3")

        [hit, _] = grounding_hits([first, second])

        assert hit.body.endswith("sicherheitstechnisch akzeptiert werden können.") and not hit.body_truncated

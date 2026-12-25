from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from knowledge_layer import register as register_module
from knowledge_layer.browse import MAX_TOPIC_COUNTS
from knowledge_layer.browse import ListFilesConfig
from knowledge_layer.browse import file_row
from knowledge_layer.browse import file_rows
from knowledge_layer.browse import group_matches
from knowledge_layer.browse import list_files
from knowledge_layer.browse import no_match_message
from knowledge_layer.browse import phrase_pattern
from knowledge_layer.browse import pick_passages
from knowledge_layer.browse import render_listing
from knowledge_layer.browse import select_files
from knowledge_layer.browse import split_alternatives
from knowledge_layer.estate.tool import FilesBrowseConfig
from knowledge_layer.estate.tool import files_browse
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval
from knowledge_layer.search import reading_as
from pydantic import ValidationError

from agent.common.brand import PRODUCT_NAME
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection
from agent.knowledge.turn_inventory import set_turn_documents


def _doc(name: str, folder: str | None = None, *, shelf: str = "project", **extra) -> AvailableDocument:
    return AvailableDocument(
        file_name=name,
        folder_path=folder,
        collection="proj_1" if shelf == "project" else f"{shelf}_1",
        shelf=shelf,
        summary=extra.pop("summary", f"Zusammenfassung von {name}"),
        **extra,
    )


PROJECT = [
    _doc("Grundriss_EG.pdf", "Plaene/Grundrisse", doc_class="plan", added_at="2026-09-01"),
    _doc("Grundriss_OG1.pdf", "Plaene/Grundrisse", doc_class="plan", added_at="2026-09-20"),
    _doc("Schnitt_A-A.pdf", "Plaene/Schnitte", doc_class="plan", added_at="2026-08-02"),
    _doc("Brandschutzkonzept.pdf", "Brandschutz", display_title="Brandschutzkonzept Müllerstraße"),
    _doc("Protokoll_Baubesprechung_03.docx", None, added_at="2026-09-28"),
    _doc("Leitfaden_Buero.pdf", None, shelf="office_shelf"),
    _doc("oib-rl_2.pdf", None, shelf="base"),
]


def _rows():
    return file_rows(PROJECT)


class TestSelectFiles:
    def test_default_lists_the_readers_own_shelves_never_the_base_corpus(self):
        listing = select_files(_rows())
        names = [row.file_name for row in listing.rows]
        assert "oib-rl_2.pdf" not in names
        assert "Leitfaden_Buero.pdf" in names
        assert listing.total == 6

    def test_no_cap_a_project_of_three_hundred_files_lists_all_of_them_paged(self):
        many = file_rows(_doc(f"Plan_{index:03}.pdf", "Plaene") for index in range(300))
        first = select_files(many, limit=100)
        last = select_files(many, offset=200, limit=100)
        assert first.total == 300
        assert [row.file_name for row in last.rows][-1] == "Plan_299.pdf"
        assert "offset=100" in render_listing(first)

    def test_a_folder_is_its_whole_subtree_and_is_matched_case_insensitively(self):
        listing = select_files(_rows(), folder="plaene")
        assert listing.folder == "Plaene"
        assert {row.file_name for row in listing.rows} == {"Grundriss_EG.pdf", "Grundriss_OG1.pdf", "Schnitt_A-A.pdf"}
        assert listing.subfolders == [("Plaene/Grundrisse", 2), ("Plaene/Schnitte", 1)]

    def test_a_folder_spelled_two_ways_is_one_folder_with_every_file(self):
        rows = file_rows(
            [
                _doc("Grundriss_EG.pdf", "Pläne/Grundrisse"),
                _doc("Leitdetails.pdf", "Plaene/Details", shelf="office_shelf"),
                _doc("Grundriss_Typ.pdf", "Plaene/grundrisse", shelf="office_shelf"),
                _doc("Uebersicht.pdf", "Plaene", shelf="office_shelf"),
            ]
        )
        listing = select_files(rows, folder="Pläne")
        assert listing.total == 4
        assert listing.subfolders == [("Pläne/Details", 1), ("Pläne/Grundrisse", 2)]
        assert listing.here == 1

    def test_the_top_level_names_every_folder_with_its_count(self):
        listing = select_files(_rows())
        assert ("Plaene", 3) in listing.subfolders
        assert ("Brandschutz", 1) in listing.subfolders
        assert listing.here == 2

    def test_an_unknown_folder_is_refused_not_guessed(self):
        text = render_listing(select_files(_rows(), folder="Statik"))
        assert 'No folder "Statik"' in text

    def test_name_words_all_match_in_name_or_title_whatever_the_umlaut_spelling(self):
        listing = select_files(_rows(), name_contains="brandschutz muellerstrasse")
        assert [row.file_name for row in listing.rows] == ["Brandschutzkonzept.pdf"]

    def test_newest_first_puts_the_latest_upload_on_top_and_undated_last(self):
        listing = select_files(_rows(), sort="newest")
        names = [row.file_name for row in listing.rows]
        assert names[0] == "Protokoll_Baubesprechung_03.docx"
        assert names.index("Grundriss_OG1.pdf") < names.index("Grundriss_EG.pdf")
        assert names[-1] in {"Brandschutzkonzept.pdf", "Leitfaden_Buero.pdf"}

    def test_added_since_and_doc_class_filter(self):
        listing = select_files(_rows(), doc_class="plan", added_since="2026-09-01")
        assert {row.file_name for row in listing.rows} == {"Grundriss_EG.pdf", "Grundriss_OG1.pdf"}

    def test_base_is_listable_when_asked(self):
        assert [row.file_name for row in select_files(_rows(), shelf="base").rows] == ["oib-rl_2.pdf"]

    def test_the_listing_says_it_is_an_index_and_names_files_verbatim(self):
        text = render_listing(select_files(_rows(), folder="Brandschutz"))
        assert '- Brandschutzkonzept.pdf · "Brandschutzkonzept Müllerstraße"' in text
        assert "An index, not a source" in text

    def test_files_still_being_read_are_named(self):
        text = render_listing(select_files(_rows()), in_flight=["Neu.pdf"])
        assert "Still processing" in text and "Neu.pdf" in text


class TestAFiledMailIsListedInTheWordsOfItsVerlauf:
    THREAD = {"latest_sent_at": "2026-05-14T14:40:00Z", "message_count": 5, "locale": "de"}
    SIGNED = {
        "sent_at": "2026-05-04T06:30:00Z",
        "from_name": "Ing. Paul Gruber",
        "from_domain": "verkehrsplanung-gruber.at",
        "signer_domain": "verkehrsplanung-gruber.at",
        "sender_trust": "external_verified",
    }
    FORGED = {
        "sent_at": "2026-05-14T14:40:00Z",
        "from_name": "Mag. Anna Huber",
        "from_domain": "ma37-wien.at",
        "sender_trust": "external_unverified",
    }

    def _listing(self, **extra) -> str:
        return render_listing(select_files(file_rows([_doc("Datei.pdf", "Korrespondenz", **extra)])))

    def test_the_verlauf_says_what_it_is_and_how_new(self):
        text = self._listing(mail_thread=self.THREAD)
        assert "E-Mail-Verlauf · 5 E-Mails, zuletzt 14.05.2026" in text

    def test_an_attachment_names_the_signed_mail_it_came_with(self):
        text = self._listing(mail_origin=self.SIGNED)
        assert "kam mit der E-Mail vom 04.05.2026 08:30 von Ing. Paul Gruber (verkehrsplanung-gruber.at)" in text

    def test_an_unconfirmed_sender_is_printed_as_unconfirmed(self):
        text = self._listing(mail_origin=self.FORGED)
        assert "von Mag. Anna Huber (ma37-wien.at, Domain nicht bestätigt)" in text

    def test_a_record_that_cannot_be_printed_honestly_prints_nothing(self):
        text = self._listing(mail_origin={**self.FORGED, "sender_trust": "trusted"})
        assert "kam mit der E-Mail" not in text and "Domain" not in text

    def test_the_verlaufs_date_is_its_newest_message_and_an_attachments_is_its_own(self):
        thread, attachment = file_rows(
            [
                _doc("Verlauf.md", mail_thread=self.THREAD),
                _doc("Berechnung.pdf", mail_origin=self.SIGNED),
            ]
        )
        assert thread.document_date == "2026-05-14"
        assert attachment.document_date is None


def _builder() -> MagicMock:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    return builder


@pytest.fixture
def scope(monkeypatch):
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [
            ScopedCollection("base_corpus", Shelf.BASE),
            ScopedCollection("proj_1", Shelf.PROJECT),
            ScopedCollection("archiv_1", Shelf.OFFICE_SHELF),
        ],
    )
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda collections: {})
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    set_turn_documents(PROJECT)
    yield
    set_turn_documents(None)


class TestListFilesTool:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_reads_the_turns_uncapped_rows(self, scope):
        text = await self._call(folder="Plaene/Grundrisse")
        assert "2 file(s) on Projektwissen and Bürobibliothek and Private Sitzung" in text
        assert "Grundriss_OG1.pdf" in text

    async def test_falls_back_to_the_scope_when_no_rows_are_bound(self, scope, monkeypatch):
        set_turn_documents(None)

        async def _documents(collection: str):
            return [AvailableDocument(file_name=f"{collection}.pdf")]

        monkeypatch.setattr("agent.knowledge.get_available_documents_async", _documents)
        text = await self._call()
        assert "proj_1.pdf" in text and "archiv_1.pdf" in text
        assert "base_corpus.pdf" not in text

    async def test_rejects_arguments_it_cannot_honour(self, scope):
        with pytest.raises(ValidationError, match="'project', 'office_shelf', 'session', 'base' or 'personal'"):
            await self._call(shelf="alles")
        assert "YYYY-MM-DD" in await self._call(added_since="letzte Woche")
        assert "Invalid doc_class" in await self._call(doc_class="kein_typ")


def _chunk(file_name: str, content: str, *, page: int, chunk_id: str, collection: str = "proj_1") -> Chunk:
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=1.0,
        file_name=file_name,
        page_number=page,
        display_citation=f"{file_name}, p.{page}",
        content_type=ContentType.TEXT,
        metadata={"page_label": str(page), "collection": collection},
    )


class TestPhraseMatching:
    def test_alternatives_split_on_the_bar_and_drop_noise(self):
        assert split_alternatives(" BA-03 | BA 03 |x| BA-03 | -- ") == ["BA-03", "BA 03"]

    def test_one_pattern_covers_case_and_umlaut_transliteration(self):
        import re

        pattern = re.compile(phrase_pattern(["Müller"]))
        assert all(pattern.search(text) for text in ("Müller", "müller", "MÜLLER", "Mueller", "MUELLER"))
        assert not pattern.search("Muller")

    def test_candidates_are_rechecked_and_counted_per_file(self):
        chunks = [
            _chunk("a.pdf", "Firma MUELLER liefert; Müller haftet", page=2, chunk_id="1"),
            _chunk("b.pdf", "Die Firma Müller", page=5, chunk_id="2"),
            _chunk("b.pdf", "Müllerstraße 3, Firma Müller", page=1, chunk_id="3"),
            _chunk("c.pdf", "nichts davon", page=1, chunk_id="4"),
        ]
        groups = group_matches(chunks, phrase_pattern(["Müller"]))
        assert [(group.file_name, group.occurrences) for group in groups] == [("b.pdf", 3), ("a.pdf", 2)]
        assert groups[0].pages == [1, 5]

    def test_passages_round_robin_across_files(self):
        groups = group_matches(
            [
                _chunk("a.pdf", "X", page=1, chunk_id="1"),
                _chunk("a.pdf", "X", page=2, chunk_id="2"),
                _chunk("b.pdf", "X", page=1, chunk_id="3"),
            ],
            phrase_pattern(["X"]),
        )
        assert [chunk.chunk_id for chunk in pick_passages(groups, limit=2)] == ["1", "3"]


class _TextStore:
    def __init__(self, chunks):
        self.chunks = chunks
        self.calls: list[dict] = []

    async def find_text(self, collection_name, pattern, filters=None, limit=500):
        self.calls.append({"collection": collection_name, "pattern": pattern, "filters": filters})
        return [chunk for chunk in self.chunks if chunk.metadata["collection"] == collection_name]

    async def retrieve(self, *args, **kwargs):  # pragma: no cover - the exact mode never ranks
        raise AssertionError("match='exact' must not run the ranked search")


@pytest.fixture
def search_with(monkeypatch, scope):

    def install(retriever):
        monkeypatch.setattr(register_module, "_get_retriever", lambda config: retriever)
        monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
        monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
        monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
        return retriever

    return install


async def _exact(**kwargs) -> str:
    config = KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    async with knowledge_retrieval(config, MagicMock()) as info:
        return await info.single_fn(info.input_schema(match="exact", **kwargs))


class TestExactSearch:
    async def test_every_matching_file_is_listed_and_the_passages_are_citable(self, search_with):
        store = search_with(
            _TextStore(
                [
                    _chunk("Grundriss_EG.pdf", "Tür T30-2 im Brandabschnitt BA-03", page=1, chunk_id="1"),
                    _chunk("Schnitt_A-A.pdf", "Trennwand zu BA-03, ba-03 Nord", page=4, chunk_id="2"),
                    _chunk("Leitfaden_Buero.pdf", "Beispiel BA-03", page=9, chunk_id="3", collection="archiv_1"),
                    _chunk("oib-rl_2.pdf", "BA-03 BA-03 BA-03", page=2, chunk_id="4", collection="base_corpus"),
                ]
            )
        )
        text = await _exact(query="BA-03")
        assert 'document "Schnitt_A-A.pdf"' in text and "] p.4\n" in text
        assert '\nMatches for "BA-03"' in text
        assert "- Schnitt_A-A.pdf (Projektwissen): 2×, p. 4" in text
        assert "- Leitfaden_Buero.pdf (Bürobibliothek): 1×, p. 9" in text
        table = text[text.index("\nMatches for") :]
        assert table.index("Schnitt_A-A.pdf") < table.index("oib-rl_2.pdf")
        assert {call["collection"] for call in store.calls} == {"proj_1", "archiv_1", "base_corpus"}

    async def test_a_folder_narrows_to_the_files_filed_under_it(self, search_with):
        store = search_with(_TextStore([]))
        text = await _exact(query="BA-03", folder="Plaene")
        assert "No match for" in text
        assert [call["collection"] for call in store.calls] == ["proj_1"]
        assert store.calls[0]["filters"] == {"folder_ancestors": "plaene"}

    async def test_each_shelf_is_asked_for_the_folder_in_its_own_spelling(self, search_with):
        set_turn_documents(
            [_doc("Grundriss.pdf", "Pläne"), _doc("Typ.pdf", "Plaene/Typen", shelf="archiv", summary="Typ")]
        )
        store = search_with(_TextStore([]))
        await _exact(query="BA-03", folder="Pläne")
        asked = {call["collection"]: call["filters"] for call in store.calls}
        assert asked == {"proj_1": {"folder_ancestors": "pläne"}, "archiv_1": {"folder_ancestors": "plaene"}}

    async def test_a_narrowing_by_type_leaves_out_the_namesake_of_another_type(self, search_with):
        set_turn_documents(
            [
                _doc("Plan.pdf", "EG", doc_class="other", document_id="doc-plan"),
                _doc("Plan.pdf", "Briefe", doc_class="law", document_id="doc-letter"),
            ]
        )
        store = search_with(_TextStore([]))
        text = await _exact(query="BA-03", doc_class="other")
        assert {"document_id": {"$nin": ["doc-letter"]}} in store.calls[0]["filters"]["$and"]
        assert "Searched: 1 documents" in text

    async def test_a_narrowing_that_names_no_file_says_so(self, search_with):
        search_with(_TextStore([]))
        assert "list_files" in await _exact(query="BA-03", folder="Statik")

    async def test_an_unsupported_backend_says_so_instead_of_reporting_no_match(self, search_with):
        class _Ranked:
            async def find_text(self, *args, **kwargs):
                return None

        search_with(_Ranked())
        assert "not available" in await _exact(query="BA-03")

    async def test_too_short_a_phrase_is_refused(self, search_with):
        search_with(_TextStore([]))
        assert "at least" in await _exact(query="E")

    async def test_an_unknown_mode_is_refused_by_the_input_check(self, search_with):
        search_with(_TextStore([]))
        config = KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
        async with knowledge_retrieval(config, MagicMock()) as info:
            with pytest.raises(ValidationError, match="'meaning', 'exact' or 'regex'"):
                info.input_schema(query="BA-03", match="fuzzy")


def test_the_exact_mode_is_never_withheld_as_a_repeat_of_the_ranked_one():
    from agent.common.tool_calls import fetch_signature

    ranked = fetch_signature({"name": "knowledge_search", "args": {"query": "BA-03"}})
    exact = fetch_signature({"name": "knowledge_search", "args": {"query": "BA-03", "match": "exact"}})
    assert ranked != exact
    assert ranked == fetch_signature({"name": "knowledge_search", "args": {"query": "ba-03", "match": "meaning"}})


@pytest.fixture
def reads_as_an_office():
    with reading_as("org_test"):
        yield


@pytest.mark.usefixtures("reads_as_an_office")
def test_the_store_query_finds_every_spelling_and_honours_a_file_filter(qdrant_store):
    retriever = _store_retriever()
    _seed(
        "proj_find",
        [
            ("a.pdf", "Firma Müller liefert", 1, {}),
            ("b.pdf", "MUELLER haftet", 2, {}),
            ("a.pdf", "nichts", 3, {}),
            ("c.pdf", "Brandabschnitt BA-03", 4, {}),
            ("d.pdf", "Brandabschnitt BA-03", 5, {}),
        ],
    )

    found = retriever._find_text_sync("proj_find", phrase_pattern(["Müller"]), None, 50)
    assert sorted((chunk.file_name, chunk.page_number) for chunk in found) == [("a.pdf", 1), ("b.pdf", 2)]
    narrowed = retriever._find_text_sync("proj_find", phrase_pattern(["BA-03"]), {"file_name": {"$in": ["c.pdf"]}}, 50)
    assert [chunk.file_name for chunk in narrowed] == ["c.pdf"]
    assert retriever._find_text_sync("no_such_collection", "x", None, 5) == []


@pytest.fixture
def turn_shelves(monkeypatch):

    def install(shelves):
        monkeypatch.setattr("agent.common.focus_file.get_turn_shelves", lambda: frozenset(shelves))

    return install


def _store_retriever():
    from knowledge_layer.search import LlamaIndexRetriever

    retriever = LlamaIndexRetriever.__new__(LlamaIndexRetriever)
    retriever._ensure_initialized = lambda: None
    return retriever


def _seed(name: str, rows: list[tuple[str, str, int, dict]]) -> None:
    from knowledge_layer_testing.vector_store import record
    from knowledge_layer_testing.vector_store import write

    write(name, [record(text, file_name, page_label=str(page), **meta) for file_name, text, page, meta in rows])


@pytest.mark.usefixtures("reads_as_an_office")
class TestExactSearchReadsTheBaseCorpusLikeTheRankedSearch:
    @pytest.fixture
    def corpus(self, monkeypatch, search_with, qdrant_store):
        retriever = _store_retriever()
        base, project = "base_exact", "proj_exact"
        _seed(
            base,
            [
                ("oib-rl_2_2023.pdf", "Brandabschnitt EI 90 gilt", 3, {"chunking": "clause"}),
                (
                    "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
                    "Brandabschnitt EI 90 neu",
                    4,
                    {"doc_class": "oib_amendment"},
                ),
                ("oib-rl_2_2023.pdf", "Deckblatt EI 90", 1, {"chunking": "page"}),
            ],
        )
        _seed(project, [("Notiz.docx", "Firma Müller, EI 90", 1, {})])
        monkeypatch.setattr(
            "agent.knowledge.scoping.get_scoped_collections_from_context",
            lambda: [ScopedCollection(base, Shelf.BASE), ScopedCollection(project, Shelf.PROJECT)],
        )
        search_with(retriever)
        set_turn_documents(
            [
                AvailableDocument(file_name="oib-rl_2_2023.pdf", collection=base, shelf="base"),
                AvailableDocument(
                    file_name="aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
                    collection=base,
                    shelf="base",
                    doc_class="oib_amendment",
                ),
                AvailableDocument(file_name="Notiz.docx", collection=project, shelf="project"),
            ]
        )
        return base

    async def _run(self, base: str, **kwargs) -> str:
        config = KnowledgeRetrievalConfig(collection_name=base, include_base_collection=True)
        async with knowledge_retrieval(config, MagicMock()) as info:
            return await info.single_fn(info.input_schema(match="exact", **kwargs))

    async def test_unnarrowed_search_drops_change_documents_and_page_chunks(self, corpus):
        text = await self._run(corpus, query="EI 90")
        assert "aenderungen_oib-rl_2" not in text
        assert "- oib-rl_2_2023.pdf (Basiswissen): 1×, p. 3" in text
        assert "Deckblatt" not in text
        assert "Notiz.docx" in text  # user collections are never filtered

    async def test_narrowed_search_composes_the_file_list_with_the_base_filter(self, corpus):
        text = await self._run(corpus, query="EI 90", file_name="oib-rl_2")
        assert "aenderungen_oib-rl_2" not in text
        assert "Deckblatt" not in text
        assert "- oib-rl_2_2023.pdf (Basiswissen): 1×, p. 3" in text

    async def test_a_search_narrowed_to_a_change_document_reads_it(self, corpus):
        text = await self._run(corpus, query="EI 90", doc_class="oib_amendment")
        assert "- aenderungen_oib-rl_2_ausgabe_mai_2023.pdf (Basiswissen): 1×, p. 4" in text
        assert "oib-rl_2_2023.pdf (Basiswissen)" not in text

    async def test_the_callers_filters_reach_every_collection(self, search_with):
        store = search_with(_TextStore([]))
        await _exact(query="BA-03", filters={"content_type": "text"})
        by_collection = {call["collection"]: call["filters"] for call in store.calls}
        assert by_collection["proj_1"] == by_collection["archiv_1"] == {"content_type": "text"}
        assert {"content_type": "text"} in by_collection["base_corpus"]["$and"]
        assert {"chunking": {"$ne": "page"}} in by_collection["base_corpus"]["$and"]

    async def test_a_filter_the_inventory_cannot_count_claims_no_number_of_documents(self, search_with):
        search_with(_TextStore([]))
        assert "Searched: " in await _exact(query="BA-03")
        assert "Searched: " not in await _exact(query="BA-03", filters={"content_type": "table"})

    async def test_document_type_and_refers_to_narrow_every_collection(self, search_with):
        store = search_with(_TextStore([]))
        await _exact(query="BA-03", document_type="permit", refers_to="EN 1992")
        for call in store.calls:
            asked = repr(call["filters"])
            assert "{'document_type': 'permit'}" in asked and "'references': {'$in'" in asked


class _FailingStore(_TextStore):
    def __init__(self, chunks, failing: set[str]):
        super().__init__(chunks)
        self.failing = failing

    async def find_text(self, collection_name, pattern, filters=None, limit=500):
        if collection_name in self.failing:
            raise ConnectionError("chroma down")
        return await super().find_text(collection_name, pattern, filters, limit)


@pytest.mark.usefixtures("reads_as_an_office")
class TestAStoreOutageIsNeverANo:
    def test_the_adapter_raises_on_an_outage_and_answers_empty_for_an_empty_collection(self, qdrant_store, monkeypatch):
        from knowledge_layer.vector_store import store as store_module

        retriever = _store_retriever()
        assert retriever._find_text_sync("no_such_collection_xyz", "x", None, 5) == []

        def down(*_args, **_kwargs):
            raise ConnectionError("qdrant down")

        monkeypatch.setattr(store_module.QdrantStore, "scroll", down)
        with pytest.raises(ConnectionError):
            retriever._find_text_sync("proj_1", "x", None, 5)

    async def test_every_collection_failing_says_the_search_did_not_run(self, search_with):
        search_with(_FailingStore([], {"proj_1", "archiv_1", "base_corpus"}))
        text = await _exact(query="BA-03")
        assert "could not run" in text
        assert "No match for" not in text and "solid no" not in text

    async def test_a_partial_failure_counts_only_what_answered_and_says_it_is_incomplete(self, search_with):
        search_with(_FailingStore([], {"archiv_1"}))
        text = await _exact(query="BA-03")
        assert "in 2 collection(s)" in text
        assert "INCOMPLETE" in text and "archiv_1" in text
        assert "belastbares Nein" not in text

    async def test_a_partial_failure_beside_matches_flags_the_table(self, search_with):
        search_with(_FailingStore([_chunk("Grundriss_EG.pdf", "BA-03", page=1, chunk_id="1")], {"archiv_1"}))
        text = await _exact(query="BA-03")
        assert "- Grundriss_EG.pdf (Projektwissen): 1×" in text
        assert "INCOMPLETE" in text


class TestNarrowingLikeTheMeaningMode:
    async def test_a_file_name_without_its_extension_finds_the_file(self, search_with):
        set_turn_documents([*PROJECT, _doc("Notiz.docx")])
        store = search_with(_TextStore([]))
        text = await _exact(query="Müller", file_name="notiz")
        assert "No file in scope" not in text
        assert store.calls[0]["filters"] == {"file_name": {"$in": ["Notiz.docx"]}}

    async def test_the_display_title_still_narrows(self, search_with):
        store = search_with(_TextStore([]))
        await _exact(query="Müller", file_name="brandschutzkonzept muellerstrasse")
        assert store.calls[0]["filters"] == {"file_name": {"$in": ["Brandschutzkonzept.pdf"]}}

    async def test_a_narrowing_onto_a_shelf_the_turn_dropped_says_so(self, search_with, turn_shelves):
        turn_shelves({"office_shelf", "session", "base"})
        search_with(_TextStore([]))
        text = await _exact(query="BA-03", file_name="Grundriss_EG.pdf")
        assert "No file in scope matches that narrowing" in text


class TestAShelfThatCouldNotBeRead:
    @pytest.fixture
    def project_down(self, monkeypatch, scope):
        async def _documents(collection):
            if collection == "proj_1":
                raise RuntimeError("database is down")
            return [_doc("Leitfaden_Buero.pdf", None, shelf="office_shelf")] if collection == "archiv_1" else []

        monkeypatch.setattr("agent.knowledge.get_available_documents_async", _documents)
        set_turn_documents(None)

    async def _list(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_the_listing_names_it_and_lists_the_others(self, project_down):
        text = await self._list()
        assert text.startswith("INCOMPLETE: Projektwissen could not be read")
        assert "Leitfaden_Buero.pdf" in text

    async def test_a_listing_of_another_shelf_is_complete(self, project_down):
        assert "INCOMPLETE" not in await self._list(shelf="office_shelf")

    async def test_a_shelf_the_turn_could_not_read_is_read_again(self, scope, monkeypatch):
        async def _documents(_collection):
            return [_doc("Grundriss_EG.pdf", "Plaene")]

        monkeypatch.setattr("agent.knowledge.get_available_documents_async", _documents)
        office = _doc("Leitfaden_Buero.pdf", None, shelf="office_shelf")
        set_turn_documents([office], unread=[ScopedCollection("proj_1", Shelf.PROJECT)])
        text = await self._list()
        assert "Leitfaden_Buero.pdf" in text and "Plaene" in text
        assert "INCOMPLETE" not in text

    async def test_a_file_listing_by_path_names_it_too(self, project_down):
        async with files_browse(FilesBrowseConfig(), _builder()) as info:
            listed = await info.single_fn(info.input_schema(how="list", path="/project"))
            found = await info.single_fn(info.input_schema(how="glob", pattern="*.pdf"))
            office = await info.single_fn(info.input_schema(how="list", path="/office"))
        assert listed.startswith("INCOMPLETE: Projektwissen could not be read")
        assert found.startswith("INCOMPLETE: Projektwissen could not be read")
        assert "INCOMPLETE" not in office

    async def test_an_exact_search_narrowed_to_a_folder_names_it(self, project_down, search_with):
        search_with(_TextStore([]))
        text = await _exact(query="BA-03", folder="Plaene")
        assert text.startswith("INCOMPLETE: Projektwissen could not be read")


class TestListFilesHonoursTheTurn:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_a_turn_restricted_to_the_office_lists_the_office(self, scope, turn_shelves):
        turn_shelves({"office_shelf", "session", "base"})
        text = await self._call()
        assert "Leitfaden_Buero.pdf" in text
        assert "Grundriss_EG.pdf" not in text
        assert "1 file(s) on Bürobibliothek and Private Sitzung" in text

    async def test_a_restriction_that_would_leave_nothing_keeps_everything(self, scope, turn_shelves):
        set_turn_documents([_doc("Grundriss_EG.pdf", "Plaene")])
        turn_shelves({"session"})
        assert "Grundriss_EG.pdf" in await self._call()


def test_the_pattern_reverses_the_transliteration_and_bounds_its_length():
    import re

    assert re.search(phrase_pattern(["MUELLER"]), "Firma Müller") and re.search(phrase_pattern(["Strasse"]), "Straße")
    assert re.search(phrase_pattern(["müller strasse"]), "MÜLLER STRASSE")
    assert phrase_pattern(["ä" * 2000]) is None


def test_the_store_finds_the_umlaut_form_of_a_transliterated_phrase(qdrant_store):
    retriever = _store_retriever()
    name = "rev_umlaut"
    _seed(name, [("a.pdf", "Firma Müller, Müllerstraße 3", 1, {}), ("b.pdf", "Müller Straße", 2, {})])

    def files(phrase: str) -> set[str]:
        return {chunk.file_name for chunk in retriever._find_text_sync(name, phrase_pattern([phrase]), None, 5)}

    assert files("MUELLER") == {"a.pdf", "b.pdf"}
    assert files("Strasse") == {"a.pdf", "b.pdf"}
    assert files("müller strasse") == {"b.pdf"}


_ORIGINALS = [
    ("oib.pdf", "Laut OIB-Richtlinie 2 gilt"),
    ("firma.pdf", "Firma Huber GmbH liefert"),
    ("umbruch.pdf", "im Brandabschnitt\n3 liegt"),
    ("nbsp.pdf", "Decke EI\u00a090 gefordert"),
    ("doppelt.pdf", "Wand EI  90 und T30"),
    ("mueller.pdf", "Firma Müller, Straße 3"),
    ("wege.pdf", "Weg und Steg nach der Regel"),
    ("geschoss.pdf", "Technikraum im EG, Schacht"),
    ("plan.pdf", "Der Brandschutzplan liegt vor"),
]


@pytest.fixture
def originals_store(qdrant_store):
    name = "orig_spellings"
    _seed(name, [(file_name, text, 1, {}) for file_name, text in _ORIGINALS])
    return name, _store_retriever()


class TestTheStoreFindsWhatAPersonWouldFind:
    @pytest.fixture
    def store(self, originals_store):
        return originals_store

    def _files(self, store, query: str) -> set[str]:
        name, retriever = store
        pattern = phrase_pattern(split_alternatives(query))
        found = retriever._find_text_sync(name, pattern, None, 50)
        assert all(group.occurrences for group in group_matches(found, pattern))
        return {chunk.file_name for chunk in found}

    @pytest.mark.parametrize(
        ("query", "expected"),
        [
            ("oib-richtlinie", {"oib.pdf"}),
            ("OIB Richtlinie", {"oib.pdf"}),
            ("gmbh", {"firma.pdf"}),
            ("Brandabschnitt 3", {"umbruch.pdf"}),
            ("EI 90", {"nbsp.pdf", "doppelt.pdf"}),
            ("MUELLER", {"mueller.pdf"}),
            ("Strasse", {"mueller.pdf"}),
            ("EG", {"geschoss.pdf"}),
        ],
    )
    def test_a_differently_written_original_is_found(self, store, query, expected):
        assert self._files(store, query) == expected

    def test_a_short_term_is_a_whole_word_not_part_of_weg_or_steg(self, store):
        assert "wege.pdf" not in self._files(store, "EG")
        assert self._files(store, "Weg") == {"wege.pdf"}

    def test_overlapping_alternatives_count_one_occurrence_once(self, store):
        name, retriever = store
        pattern = phrase_pattern(split_alternatives("Brandschutz | Brandschutzplan"))
        groups = group_matches(retriever._find_text_sync(name, pattern, None, 50), pattern)
        assert [(group.file_name, group.occurrences) for group in groups] == [("plan.pdf", 1)]


def test_overlapping_alternatives_are_counted_once_in_python_too():
    chunk = _chunk("a.pdf", "Brandschutzplan und Brandschutz", page=1, chunk_id="1")
    for query in ("Brandschutz | Brandschutzplan", "Brandschutzplan | Brandschutz"):
        [group] = group_matches([chunk], phrase_pattern(split_alternatives(query)))
        assert group.occurrences == 2


def test_the_no_says_what_it_tolerated_and_that_a_short_term_is_a_whole_word():
    text = no_match_message(["EG", "Brandschutzplan"], 3)
    assert "line break" in text and "ß/ss" in text
    assert '"EG" was searched as a whole word only' in text
    assert '"Brandschutzplan" was searched as a whole word only' not in text


async def test_a_query_too_long_for_one_pattern_is_refused(search_with):
    store = search_with(_TextStore([]))
    query = " | ".join(f"Müllerstraße Brandabschnitt Süd {index} " * 8 for index in range(6))
    assert "too long" in await _exact(query=query)
    assert store.calls == []


class TestAShelfTheTurnRemoved:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_an_explicit_shelf_outside_the_selection_says_so_instead_of_no_files(self, scope, turn_shelves):
        turn_shelves({"office_shelf", "session", "base"})
        text = await self._call(shelf="project")
        assert "Keine Datei" not in text
        assert "to Bürobibliothek, Private Sitzung and Basiswissen" in text
        assert "so Projektwissen is not listed here" in text
        assert "Grundriss_EG.pdf" not in text


def _typed(*tag_sets: tuple[str, ...], folder: str = "Plaene"):
    return file_rows(_doc(f"Datei_{index:02}.pdf", folder, tags=tags) for index, tags in enumerate(tag_sets))


def _profile_line(text: str) -> str:
    return next(line for line in text.splitlines() if line.startswith("Dokumentart ("))


class TestTheDokumentartProfile:
    def test_it_counts_the_whole_selection_so_a_page_does_not_change_it(self):
        rows = _typed(*[("Grundriss",)] * 5, *[("Schnitt",)] * 2)

        first = select_files(rows, limit=2)
        last = select_files(rows, offset=6, limit=2)

        assert first.types == last.types == [("Grundriss", 5), ("Schnitt", 2)]
        expected = f"Dokumentart (assigned by {PRODUCT_NAME}): Grundriss 5 · Schnitt 2."
        assert _profile_line(render_listing(first)) == _profile_line(render_listing(last)) == expected

    def test_a_tag_repeated_on_one_row_is_counted_once(self):
        listing = select_files(_typed(("Grundriss", "Grundriss", "Brandschutz")))
        assert listing.types == [("Grundriss", 1)]
        assert listing.untyped == 0

    def test_a_row_with_only_discipline_or_unknown_tags_is_untyped(self):
        listing = select_files(_typed(("Brandschutz",), ("Mystery",), ("Schnitt", "Schallschutz"), ()))
        assert listing.types == [("Schnitt", 1)]
        assert listing.untyped == 3

    def test_the_untyped_count_is_named_on_the_profile_line(self):
        text = render_listing(select_files(_typed(("Grundriss",), ("Brandschutz",))))
        assert _profile_line(text) == f"Dokumentart (assigned by {PRODUCT_NAME}): Grundriss 1; without Dokumentart: 1."


LATITUDE = 47.812345
LONGITUDE = 13.045678


def _topical(*topic_sets: tuple[str, ...], folder: str = "Fotos"):
    return file_rows(
        _doc(f"Datei_{index:02}.jpg", folder, topics=list(topics)) for index, topics in enumerate(topic_sets)
    )


def _profile(text: str, label: str) -> str:
    return next(line for line in text.splitlines() if line.startswith(label))


class TestTopicsAndCaptureInTheListing:
    def test_a_row_shows_themen_then_the_photo_date_and_camera_before_the_upload_date(self):
        rows = file_rows(
            [
                _doc(
                    "Foto.jpg",
                    "Fotos",
                    tags=["Foto"],
                    topics=["Attika", "Fluchtweg"],
                    capture={"captured_at": "2026-10-09T14:30:00+02:00", "camera": "Canon EOS R5"},
                    added_at="2026-10-10",
                )
            ]
        )
        line = next(line for line in render_listing(select_files(rows)).splitlines() if line.startswith("- Foto.jpg"))
        assert (
            "Tags: Foto · Topics: Attika, Fluchtweg · taken 2026-10-09 (camera: Canon EOS R5) "
            "· uploaded 2026-10-10" in line
        )

    def test_coordinates_never_appear_in_the_listing_for_a_model_object(self):
        rows = file_rows(
            [
                _doc(
                    "Foto.jpg",
                    "Fotos",
                    capture={
                        "captured_at": "2026-10-09T14:30:00",
                        "latitude": LATITUDE,
                        "longitude": LONGITUDE,
                        "camera": "Canon EOS R5",
                    },
                )
            ]
        )
        text = render_listing(select_files(rows))
        assert "taken 2026-10-09" in text
        assert str(LATITUDE) not in text
        assert str(LONGITUDE) not in text

    def test_coordinates_are_never_read_from_a_dict_row_either(self):
        row = {
            "file_name": "Foto.jpg",
            "collection": "proj_1",
            "shelf": "project",
            "capture": {"captured_at": "2026-10-09T14:30:00", "latitude": LATITUDE, "longitude": LONGITUDE},
        }
        text = render_listing(select_files(file_rows([row])))
        assert "taken 2026-10-09" in text
        assert str(LATITUDE) not in text and str(LONGITUDE) not in text
        assert not hasattr(file_row(row), "latitude")

    def test_a_topic_filter_matches_part_of_a_topic_whatever_the_umlaut_spelling(self):
        rows = _topical(("Holzrahmenbau",), ("Fensteröffnung",), ("Attika",))
        assert [row.file_name for row in select_files(rows, topic="holz").rows] == ["Datei_00.jpg"]
        assert [row.file_name for row in select_files(rows, topic="fensteroeffnung").rows] == ["Datei_01.jpg"]
        assert select_files(rows, topic="Stiege").rows == []

    def test_a_topic_filter_is_a_filter_so_the_folder_overview_is_left_out(self):
        rows = _topical(("Attika",), ("Holz",))
        assert select_files(rows).subfolders == [("Fotos", 2)]
        assert select_files(rows, topic="attika").subfolders == []

    def test_the_topic_profile_counts_each_file_once_and_names_the_most_frequent_first(self):
        rows = _topical(("Attika", "Fluchtweg"), ("attika",), ("Holz",))
        listing = select_files(rows)
        assert listing.topics == [("Attika", 2), ("Fluchtweg", 1), ("Holz", 1)]
        assert (
            f"Topics (recognised by {PRODUCT_NAME}): Attika 2 · Fluchtweg 1 · Holz 1."
            in render_listing(listing).splitlines()
        )

    def test_the_profile_names_at_most_eight_topics_and_counts_the_whole_selection(self):
        rows = _topical(*[(f"Thema{index:02}",) for index in range(10)])
        listing = select_files(rows, limit=1)
        line = _profile(render_listing(listing), f"Topics (recognised by {PRODUCT_NAME})")
        assert len(listing.topics) == 10
        assert line.count(" · ") == MAX_TOPIC_COUNTS - 1
        assert "Thema08" not in line


def _revisions():
    return file_rows(
        [
            _doc("EG_Grundriss_Index_A_2026-06-01.pdf", "alt", added_at="2026-06-01"),
            _doc("EG_Grundriss_Index_B_2026-07-02.pdf", "Zeichnungen", added_at="2026-07-02"),
            _doc("Baubeschreibung.pdf", "Zeichnungen", added_at="2026-07-03"),
            _doc("EG_Grundriss_Index_C_2026-08-14.pdf", shelf="office_shelf", added_at="2026-08-14"),
        ]
    )


def test_an_older_revision_is_marked_and_names_the_current_one():
    text = render_listing(select_files(_revisions(), shelf="project"))
    older = next(line for line in text.splitlines() if line.startswith("- EG_Grundriss_Index_A"))
    current = next(line for line in text.splitlines() if line.startswith("- EG_Grundriss_Index_B"))
    assert "older Fassung (Index A · 01.06.2026)" in older
    assert "current by file name: EG_Grundriss_Index_B_2026-07-02.pdf" in older
    assert "current Fassung (Index B · 02.07.2026; 1 older" in current
    assert "Fassung" not in next(line for line in text.splitlines() if line.startswith("- Baubeschreibung"))
    assert "Fassungen: 1 document(s)" in text


def test_a_folder_filter_keeps_the_mark_of_a_current_revision_kept_elsewhere():
    text = render_listing(select_files(_revisions(), shelf="project", folder="alt"))
    assert "current by file name: EG_Grundriss_Index_B_2026-07-02.pdf" in text
    assert "Fassungen: 1 document(s)" in text


def test_revisions_never_span_two_shelves():
    text = render_listing(select_files(_revisions(), shelf="office_shelf"))
    assert "Fassung" not in text


class TestTheIngestsReadingInAListing:
    def _row(self, **extra):
        return file_row(
            {
                "file_name": "Baubeschreibung.pdf",
                "collection": "proj_1",
                "shelf": "project",
                "summary": "Text.",
                **extra,
            }
        )

    def test_the_type_facts_references_and_unread_pages_are_on_the_row(self):
        row = self._row(
            dossier={
                "document_type": "building_description",
                "facts": [
                    {"key": "building_class", "value": "4", "unit": None, "page": 3},
                    {"key": "room_height", "value": "2,60", "unit": "m", "page": None},
                ],
            },
            doc_references=[{"kind": "norm", "key": "önorm b 1600", "label": "ÖNORM B 1600", "pages": [2]}],
            coverage={"pages": 12, "not_read": 1},
        )
        line = render_listing(select_files([row]))

        assert "Type: building description" in line
        assert "States: building_class 4 (p. 3); room_height 2,60 m" in line
        assert "Refers to: ÖNORM B 1600" in line
        assert "1 page(s) not fully read" in line

    def test_the_facts_and_references_are_bounded(self):
        from knowledge_layer.browse import MAX_ROW_FACTS
        from knowledge_layer.browse import MAX_ROW_REFERENCES

        row = self._row(
            dossier={"facts": [{"key": "units", "value": str(n)} for n in range(20)]},
            doc_references=[{"label": f"DIN {n}"} for n in range(20)],
        )
        assert len(row.facts) == MAX_ROW_FACTS and len(row.references) == MAX_ROW_REFERENCES

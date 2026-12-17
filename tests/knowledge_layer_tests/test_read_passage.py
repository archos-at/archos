from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import _MAX_PASSAGE_CHUNKS
from knowledge_layer.read_passage import _READ_PASSAGE_DESCRIPTION
from knowledge_layer.read_passage import PassageTarget
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import _clause_sort_key
from knowledge_layer.read_passage import _document_names
from knowledge_layer.read_passage import _matches
from knowledge_layer.read_passage import _page_clauses
from knowledge_layer.read_passage import _passage_filters
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

OIB = "oib-rl_2_ausgabe_mai_2023.pdf"
OIB_TARGET = PassageTarget(collection="base_corpus", file_name=OIB, shelf=None)


def _document(file_name: str, display_title: str | None = None) -> SimpleNamespace:
    return SimpleNamespace(file_name=file_name, display_title=display_title, summary=None, tags=None)


def _chunk(*, clause: str | None = None, page: int | None = None, content: str = "Text", chunk_id: str = "c1") -> Chunk:
    metadata: dict[str, object] = {}
    if clause:
        metadata["clause_id"] = clause
    if page is not None:
        metadata["page_label"] = str(page)
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=0.71,
        file_name=OIB,
        page_number=page,
        display_citation=f"{OIB}, p.{page}",
        content_type=ContentType.TEXT,
        metadata=metadata,
    )


class _Store:
    def __init__(self, chunks, documents):
        self.chunks = chunks
        self.documents = documents
        self.calls: list[dict] = []

    async def retrieve(self, query, collection_name, top_k, filters):
        self.calls.append({"query": query, "collection": collection_name, "top_k": top_k, "filters": filters})
        return SimpleNamespace(chunks=list(self.chunks), success=True, error_message=None)


@pytest.fixture
def store(monkeypatch):
    chunks = [
        _chunk(clause="3.5.2", page=12, content="Fluchtweglänge …", chunk_id="a"),
        _chunk(clause="3.5.3", page=12, content="Notwendiger Treppenraum …", chunk_id="b"),
        _chunk(clause="4.1", page=13, content="Rauchabzug …", chunk_id="c"),
    ]
    handle = _Store(chunks, [_document(OIB, "OIB-Richtlinie 2, Ausgabe Mai 2023")])

    async def _documents(collection: str):
        return list(handle.documents)

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: handle)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    return handle


def _builder() -> MagicMock:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    return builder


async def _read(**kwargs) -> str:
    async with read_passage(ReadPassageConfig(), _builder()) as info:
        return await info.single_fn(info.input_schema(**kwargs))


class TestResolution:
    def test_a_document_answers_to_its_file_name_title_and_derived_title(self):
        names = _document_names(_document(OIB, "Hausname 2"))
        assert names == [
            OIB,
            "Hausname 2",
            "OIB-Richtlinie 2, Ausgabe Mai 2023",
            "OIB-Richtlinie 2",
            "OIB 2",
            "OIB-RL 2",
        ]

    def test_a_released_file_answers_to_the_names_its_stored_title_gives(self):
        document = _document("oib-rl-2-3-text-b0617800e09a.pdf", "OIB-Richtlinie 2.3, Ausgabe 2023")
        names = _document_names(document)
        assert {"OIB-Richtlinie 2.3, Ausgabe 2023", "OIB-Richtlinie 2.3", "OIB 2.3", "OIB-RL 2.3"} <= set(names)
        assert _matches(document, "oib 2.3")
        assert not _matches(document, "oib 2")

    @pytest.mark.parametrize(
        "wanted",
        ["OIB 2.1", "OIB-RL 2.1", "OIB-Richtlinie 2.1", "oib-richtlinie 2.1"],
    )
    def test_a_member_answers_to_the_names_the_family_line_uses(self, wanted: str):
        assert _matches(_document("oib-rl_2.1_ausgabe_mai_2023.pdf"), wanted.strip().casefold())

    @pytest.mark.parametrize("wanted", ["OIB 2", "OIB-RL 2", "OIB-Richtlinie 2"])
    def test_a_parts_alias_never_opens_its_sibling(self, wanted: str):
        assert not _matches(_document("oib-rl_2.1_ausgabe_mai_2023.pdf"), wanted.casefold())

    def test_a_guide_gets_no_member_alias(self):
        names = _document_names(_document("oib-rl_2_leitfaden_ausgabe_mai_2023.pdf"))
        assert not any(name.startswith(("OIB 2", "OIB-RL 2")) for name in names)

    @pytest.mark.parametrize(
        "wanted",
        [OIB, OIB.upper(), "  OIB-Richtlinie 2, Ausgabe Mai 2023  "],
    )
    def test_any_of_its_names_resolves_it(self, wanted: str):
        assert _matches(_document(OIB), wanted.strip().casefold())

    def test_a_near_name_does_not(self):
        assert not _matches(_document("oib-rl_2.3_ausgabe_mai_2023.pdf"), "oib-richtlinie 2, ausgabe mai 2023")

    def test_an_edition_title_also_answers_to_the_work_it_is_an_edition_of(self):
        guideline = _document("oib-rl-3-2023-text-192f7d863f80.pdf", "OIB-Richtlinie 3, Ausgabe Mai 2023")

        assert _matches(guideline, "oib-richtlinie 3")

    def test_an_amendment_or_a_guide_never_answers_to_the_guideline_name(self):
        amendment = _document(
            "aenderungen_oib-rl_3_ausgabe_mai_2023.pdf", "Änderungen zu OIB-Richtlinie 3, Ausgabe Mai 2023"
        )
        notes = _document(
            "oib-rl-3-erlaeuterungen-2023-text-12c15a8e3f57.pdf", "OIB-Richtlinie 3 - Erläuterungen, Ausgabe Mai 2023"
        )

        for document in (amendment, notes):
            assert not _matches(document, "oib-richtlinie 3")
        assert _matches(notes, "oib-richtlinie 3 - erläuterungen")

    def test_a_title_without_an_edition_keeps_its_whole_name(self):
        assert _document_names(_document("Plan.pdf", "Lageplan, Bauteil A")) == ["Plan.pdf", "Lageplan, Bauteil A"]

    async def test_the_guideline_name_opens_the_guideline_not_its_amendment(self, store):
        guideline = "oib-rl-3-2023-text-192f7d863f80.pdf"
        store.documents = [
            _document("aenderungen_oib-rl_3_ausgabe_mai_2023.pdf", "Änderungen zu OIB-Richtlinie 3, Ausgabe Mai 2023"),
            _document(guideline, "OIB-Richtlinie 3, Ausgabe Mai 2023"),
        ]

        out = await _read(document="OIB-Richtlinie 3", clause="3.5.2")

        assert "No document in scope is named" not in out
        assert {"file_name": {"$eq": guideline}} in store.calls[0]["filters"]["$and"]

    async def test_a_work_name_two_editions_share_is_refused_with_each_edition_to_pass_back(self, store):
        store.documents = [
            _document("oib-rl-3-2019-text-9039df001347.pdf", "OIB-Richtlinie 3, Ausgabe April 2019"),
            _document("oib-rl-3-2023-text-192f7d863f80.pdf", "OIB-Richtlinie 3, Ausgabe Mai 2023"),
        ]

        out = await _read(document="OIB-Richtlinie 3", clause="11.2")

        assert "names 2 different documents" in out
        assert "- /oib-rl-3-2019-text-9039df001347.pdf · OIB-Richtlinie 3, Ausgabe April 2019" in out
        assert "- /oib-rl-3-2023-text-192f7d863f80.pdf · OIB-Richtlinie 3, Ausgabe Mai 2023" in out
        assert store.calls == []

    async def test_an_unknown_document_is_refused_and_names_no_substitute(self, store):
        out = await _read(document="Brandschutzkonzept Wien.pdf", clause="3.5.2")

        assert "No document in scope is named" in out
        assert "knowledge_search" in out
        assert store.calls == []
        assert "--- Result 1 ---" not in out

    async def test_a_document_with_no_such_clause_says_so_rather_than_returning_a_neighbour(self, store):
        store.chunks = []

        out = await _read(document=OIB, clause="9.9.9")

        assert "carries no passage at" in out
        assert "Pkt. 9.9.9" in out


class TestTheFilterIsTheAnswer:
    def test_a_clause_request_filters_on_file_and_clause(self):
        assert _passage_filters(OIB_TARGET, "3.5.2", None) == {
            "$and": [
                {"file_name": {"$eq": OIB}},
                {"$or": [{"clause_id": {"$eq": "3.5.2"}}, {"clause_ids": {"$eq": "3.5.2"}}]},
            ]
        }

    def test_a_combined_heading_is_found_under_each_clause_it_names(self):
        from knowledge_layer.read_passage.outline import _addresses

        chunk = SimpleNamespace(metadata={"clause_id": "7.8.7", "clause_ids": ["7.8.7", "7.8.8", "7.8.9", "7.8.10"]})
        assert all(_addresses(chunk, clause, None) for clause in ("7.8.7", "7.8.9", "7.8.10"))
        assert not _addresses(chunk, "7.8.11", None)

    def test_a_page_request_compares_labels_as_STRINGS_and_reaches_every_span_that_holds_the_page(self):
        clauses = _passage_filters(OIB_TARGET, None, 59)["$and"]
        assert clauses[1]["page_label"]["$in"][0] == "1" and clauses[1]["page_label"]["$in"][-1] == "59"
        assert {"page_label": {"$eq": "59"}} in clauses[2]["$or"]
        assert "59" in clauses[2]["$or"][1]["page_end"]["$in"]

    def test_both_together_read_that_clause_on_that_page(self):
        clauses = _passage_filters(OIB_TARGET, "3.5.2", 12)["$and"]
        assert clauses == [
            {"file_name": {"$eq": OIB}},
            {"$or": [{"clause_id": {"$eq": "3.5.2"}}, {"clause_ids": {"$eq": "3.5.2"}}]},
            *_page_clauses(12),
        ]

    async def test_a_clause_request_drops_the_page_beside_it(self, store):
        await _read(document="OIB-Richtlinie 2, Ausgabe Mai 2023", clause="3.5.2", page=13)

        call = store.calls[0]
        assert {"$or": [{"clause_id": {"$eq": "3.5.2"}}, {"clause_ids": {"$eq": "3.5.2"}}]} in call["filters"]["$and"]
        assert not any("page_label" in clause for clause in call["filters"]["$and"])

    async def test_the_clause_reaches_the_store_as_a_filter(self, store):
        await _read(document="OIB-Richtlinie 2, Ausgabe Mai 2023", clause="3.5.2")

        call = store.calls[0]
        assert call["collection"] == "base_corpus"
        assert call["top_k"] == _MAX_PASSAGE_CHUNKS
        assert {"$or": [{"clause_id": {"$eq": "3.5.2"}}, {"clause_ids": {"$eq": "3.5.2"}}]} in call["filters"]["$and"]

    async def test_the_former_argument_name_still_opens_the_clause(self, store):
        await _read(document="OIB-Richtlinie 2, Ausgabe Mai 2023", punkt="3.5.2")

        call = store.calls[0]
        assert {"$or": [{"clause_id": {"$eq": "3.5.2"}}, {"clause_ids": {"$eq": "3.5.2"}}]} in call["filters"]["$and"]

    async def test_the_schema_names_only_the_new_argument(self):
        async with read_passage(ReadPassageConfig(), _builder()) as info:
            properties = info.input_schema.model_json_schema()["properties"]

        assert "clause" in properties
        assert "punkt" not in properties

    async def test_a_page_reaches_the_store_as_a_filter(self, store):
        await _read(document=OIB, page=12)

        (call,) = store.calls
        assert _page_clauses(12)[0] in call["filters"]["$and"]

    async def test_a_continuation_page_reaches_the_chunk_that_runs_onto_it(self, store):
        spans = [(1, 1), (1, 2), (3, 3), (3, 4), (4, 4), (4, 4)]
        store.chunks = []
        for index, (label, end) in enumerate(spans):
            chunk = _chunk(clause="1", page=label, content=f"Teil {index}", chunk_id=f"s{index}")
            chunk.metadata["page_end"] = str(end)
            store.chunks.append(chunk)

        out = await _read(document=OIB, page=2)

        assert "Teil 1" in out
        assert not any(f"Teil {index}" in out for index in (0, 2, 3, 4, 5))
        (call,) = store.calls
        assert call["top_k"] > _MAX_PASSAGE_CHUNKS, "the window is fetched whole, then filtered"

    async def test_a_passage_read_says_it_read_a_locus_not_that_it_found_documents(self, store):
        out = await _read(document=OIB, page=13)

        assert out.startswith(f"Read 1 passage(s) of {OIB}, S. 13, in reading order:")
        assert "relevant document(s)" not in out

    async def test_a_page_read_keeps_a_chunk_without_page_end_to_its_own_page(self, store):
        out = await _read(document=OIB, page=13)
        assert "Rauchabzug" in out and "Fluchtweglänge" not in out

    def test_a_paragraph_locator_asks_for_both_spellings(self):
        assert _passage_filters(OIB_TARGET, "§3", None)["$and"][1] == {
            "$or": [{"clause_id": {"$in": ["§ 3", "§3"]}}, {"clause_ids": {"$in": ["§ 3", "§3"]}}]
        }

    async def test_neither_clause_nor_page_outlines_the_document_instead_of_refusing(self, store):
        store.chunks = [_chunk(page=1, content="Titelblatt …", chunk_id="t1")]

        out = await _read(document=OIB)

        assert "Provide `clause=`" not in out
        assert "not structured in Punkte" in out
        assert "## Gliederung" not in out
        assert len(store.calls) == 2

    def test_the_order_is_page_then_clause_numerically(self):
        chunks = [
            _chunk(clause="3.10", page=5, chunk_id="x"),
            _chunk(clause="3.9", page=5, chunk_id="y"),
            _chunk(clause="1.1", page=4, chunk_id="z"),
        ]
        assert [c.chunk_id for c in sorted(chunks, key=_clause_sort_key)] == ["z", "y", "x"]

    def test_a_long_tables_row_groups_come_back_in_order(self):
        from oib_retrieval.chunking.captioned_tables import PageTable
        from oib_retrieval.chunking.clause_chunking import clause_documents

        body = "\n".join(f"{n} Punkt Nummer {n}\nText zu Punkt {n}, lang genug um zu zählen." for n in range(1, 8))
        rows = [[f"{n} Bauteil mit einer längeren Bezeichnung", "REI 60", "REI 90"] for n in range(120)]
        table = PageTable("1a", "Brandverhalten", [["Gegenstand", "GK 4", "GK 5"], *rows], 2)
        pages = [
            {"page_number": 1, "text": "OIB-Richtlinie 9 Ausgabe Mai 2023\n" + body},
            {"page_number": 2, "text": "", "tables": [table]},
        ]
        groups = [d for d in clause_documents(pages, OIB, 1) if d.metadata["chunking"] == "table"]
        assert len(groups) > 2
        chunks = [
            _chunk(clause="Tabelle 1a", page=2, content=doc.text, chunk_id=f"{9 - index}")
            for index, doc in enumerate(groups)
        ]
        for chunk, doc in zip(chunks, groups, strict=True):
            chunk.metadata["table_part"] = doc.metadata["table_part"]

        ordered = sorted(chunks, key=_clause_sort_key)

        assert [f"Teil {n} von {len(groups)}" in c.content for n, c in enumerate(ordered, start=1)] == [True] * len(
            groups
        )

    def test_a_long_sections_parts_come_back_in_order(self):
        chunks = [_chunk(clause="3.2", page=7, chunk_id=f"{9 - n}") for n in range(1, 4)]
        for part, chunk in enumerate(chunks, start=1):
            chunk.metadata["section_part"] = part
        assert [c.metadata["section_part"] for c in sorted(chunks, key=_clause_sort_key)] == [1, 2, 3]

    def test_pageless_sections_come_back_in_document_order_not_alphabetically(self):
        titles = ["Modellangaben", "Geschoße", "Bauteile nach Typ", "Materialien"]
        chunks = [_chunk(clause=title, chunk_id=title) for title in titles]
        for order, chunk in enumerate(chunks):
            chunk.metadata["section_order"] = order
        assert [c.chunk_id for c in sorted(reversed(chunks), key=_clause_sort_key)] == titles


class TestFormatParity:
    async def test_the_located_passage_renders_exactly_as_a_searched_one(self, store):
        from knowledge_layer.search import format_results

        out = await _read(document=OIB, clause="3.5.2")

        located = _chunk(clause="3.5.2", page=12, content="Fluchtweglänge …", chunk_id="a")
        located.metadata["collection"] = "base_corpus"
        located.metadata["shelf"] = str(Shelf.BASE)
        expected = format_results(
            RetrievalResult(
                chunks=[located],
                query="Pkt. 3.5.2",
                backend="read_passage",
                success=True,
            ),
            f"{OIB}, Pkt. 3.5.2",
            reading_of=f"{OIB}, Pkt. 3.5.2",
        )
        assert out == expected

    async def test_the_block_carries_the_citation_the_clause_and_the_trace_lanes(self, store):
        out = await _read(document=OIB, clause="3.5.2")

        assert f"Citation: {OIB}, p.12" in out
        assert "Punkt: 3.5.2" in out
        assert "## Trace-Lanes" in out


class TestLaneToolStamp:
    async def test_the_captured_hit_names_read_passage_as_its_tool(self, store):
        from agent.common import turn_status

        token = turn_status.begin_lane_capture()
        try:
            await _read(document=OIB, clause="3.5.2")
            captured = turn_status.get_lane_captures()
        finally:
            turn_status.end_lane_capture(token)

        assert captured, "the read recorded no lane hit at all"
        assert {hit.get("tool") for hit in captured} == {"read_passage"}

    async def test_the_stamp_stays_out_of_the_block_the_model_reads(self, store):
        out = await _read(document=OIB, clause="3.5.2")

        assert '"tool"' not in out

    async def test_the_scope_does_not_outlive_the_call(self, store):
        from agent.common import turn_status

        await _read(document=OIB, clause="3.5.2")

        assert turn_status.current_lane_tool() is None

    async def test_only_the_addressed_clause_is_returned(self, store):
        out = await _read(document=OIB, clause="3.5.2")

        assert "Fluchtweglänge" in out
        assert "Rauchabzug" not in out


class TestTheContract:
    def test_the_description_names_the_search_as_the_boundary(self):
        assert "WHEN NOT TO CALL" not in _READ_PASSAGE_DESCRIPTION
        assert "cannot find a document from a topic (`knowledge_search` does)" in _READ_PASSAGE_DESCRIPTION

    def test_the_checkpoint_sentence_is_an_optional_argument(self):
        assert "`conclusion=` is optional" in _READ_PASSAGE_DESCRIPTION

    async def test_a_conclusion_changes_nothing_about_what_is_opened(self, store):
        with_sentence = await _read(document=OIB, clause="3.5.2", conclusion="Ich brauche den Treppenraum.")
        without = await _read(document=OIB, clause="3.5.2")

        assert with_sentence == without
        assert all("conclusion" not in str(call["filters"]) for call in store.calls)


class TestSubclauses:
    async def test_a_clause_comes_with_its_subclauses_in_reading_order(self, store):
        store.chunks = [
            _chunk(clause="11.3", page=12, content="Raumhöhe von Nebenräumen", chunk_id="d"),
            _chunk(clause="11.2.2", page=12, content="Dachgeschoß mindestens 2,30 m", chunk_id="c"),
            _chunk(clause="11.2", page=11, content="Raumhöhe von Aufenthaltsräumen", chunk_id="a"),
            _chunk(clause="11.2.1", page=11, content="lichte Raumhöhe mindestens 2,50 m", chunk_id="b"),
            _chunk(clause="11", page=11, content="Niveau und Höhe der Räume", chunk_id="p"),
        ]

        out = await _read(document=OIB, clause="11.2")

        assert out.index("Aufenthaltsräumen") < out.index("2,50 m") < out.index("2,30 m")
        assert "Nebenräumen" not in out and "Niveau und Höhe" not in out
        assert "past the answer budget" not in out
        clause_call, subtree_call = store.calls
        assert {"$or": [{"clause_id": {"$eq": "11.2"}}, {"clause_ids": {"$eq": "11.2"}}]} in clause_call["filters"][
            "$and"
        ]
        assert subtree_call["filters"] == {"$and": [{"file_name": {"$eq": OIB}}, {"reading_order": {"$gte": 11}}]}

    async def test_subclauses_past_the_answer_budget_are_named_with_how_to_open_them(self, store):
        from knowledge_layer.read_passage.ranges import _MAX_READ_CHARS

        long = "x" * (_MAX_READ_CHARS // 4)
        store.chunks = [
            _chunk(clause="11.2", page=11, content="Raumhöhe von Aufenthaltsräumen", chunk_id="a"),
            *(
                _chunk(clause=f"11.2.{n}", page=11 + n, content=f"Teil {n} {long}", chunk_id=f"s{n}")
                for n in range(1, 7)
            ),
        ]

        out = await _read(document=OIB, clause="11.2")

        assert "Teil 3" in out and "Teil 4" not in out
        assert "Pkt. 11.2 goes on past the answer budget: Pkt. 11.2.4, 11.2.5, 11.2.6 are not shown." in out
        assert "clause=..." in out

    async def test_a_clause_that_is_no_number_has_no_subclauses_to_fetch(self, store):
        store.chunks = [_chunk(clause="Tabelle 3", page=12, content="Tabelle", chunk_id="t")]

        await _read(document=OIB, clause="Tabelle 3")

        assert len(store.calls) == 1

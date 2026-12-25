from __future__ import annotations

import threading
import tracemalloc
from types import SimpleNamespace

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import StandIn
from agent_testing.file_service import page
from agent_testing.file_service import stand_in_file_service
from agent_testing.passages import passages
from knowledge_layer import stored_pages
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import EstateBackend
from knowledge_layer.estate import PagesRefused
from knowledge_layer.estate import backend as estate_module
from knowledge_layer.estate import no_such_file
from knowledge_layer.estate import pages_for_lines
from knowledge_layer.estate import parse_pages
from knowledge_layer_testing.estate_read import BSK
from knowledge_layer_testing.estate_read import PAGES
from knowledge_layer_testing.estate_read import RESTRICTED
from knowledge_layer_testing.estate_read import SECRET
from knowledge_layer_testing.estate_read import TURN
from knowledge_layer_testing.estate_read import _backend
from knowledge_layer_testing.estate_read import _capture  # noqa: F401 - autouse fixture
from knowledge_layer_testing.estate_read import _page_reader

from agent.common import file_service
from agent.common.grounding_block import get_grounding_block
from agent.common.licensed_text import LICENSED
from agent.common.licensed_text import LicenceTerms
from agent.common.stored_file import StoredFile
from agent.common.tool_facts import collecting_facts
from agent.knowledge.restricted_use import RestrictedUse
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_restricted_use
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection


class TestTenancy:
    async def test_one_backend_serves_each_turn_its_own_rows(self) -> None:
        backend = _backend()
        assert [f.path for f in await backend.listable_files()] == [
            "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md",
            "/project/Notiz.txt",
        ]
        token = TURN.set("org_b")
        try:
            assert [f.path for f in await backend.listable_files()] == ["/project/Fremd.pdf.md"]
            missing = await backend.read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md")
        finally:
            TURN.reset(token)
        assert missing.status == "error"
        assert missing.text.startswith('No file "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md".')


class TestPrivacy:
    async def test_a_guessed_restricted_path_reads_exactly_like_a_miss(self) -> None:
        backend = _backend(restricted=())
        guessed = await backend.read_file("/project/Personal/Vertrag.pdf.md")
        absent = await backend.read_file("/project/Personal/Vertrxg.pdf.md")
        assert guessed.status == absent.status == "error"
        assert guessed.text == no_such_file("/project/Personal/Vertrag.pdf.md")
        assert absent.text == no_such_file("/project/Personal/Vertrxg.pdf.md")
        assert "Vertrag" not in absent.text.split("\n", 1)[1]

    async def test_a_restricted_document_reads_once_its_collection_may_be_named(self, monkeypatch) -> None:
        backend = EstateBackend(
            SimpleNamespace(),
            rows_loader=lambda: _async([BSK]),
            page_reader=_page_reader({"Vertrag.pdf": {1: "§ 1 Gehalt"}}),
        )
        monkeypatch.setattr(backend, "entries", lambda: [ScopedCollection(RESTRICTED, "project")])

        async def rows_of(entries):
            return [SECRET] if entries else []

        monkeypatch.setattr(estate_module, "_rows_of", rows_of)
        before = await backend.read_file("/project/Personal/Vertrag.pdf.md")
        assert before.text == no_such_file("/project/Personal/Vertrag.pdf.md")

        use = RestrictedUse(organization_id="o", user_id="u", conversation_id="c", project_id="p")
        use.admitted.add(RESTRICTED)
        token = bind_restricted_use(use)
        try:
            after = await backend.read_file("/project/Personal/Vertrag.pdf.md")
        finally:
            reset_restricted_use(token)
        assert after.status == "ok"
        assert 'document "Vertrag.pdf"' in after.text and "\n[1] p.1\n" in after.text

    async def test_a_restricted_document_is_never_suggested(self) -> None:
        backend = _backend(restricted=[SECRET])
        result = await backend.read_file("/project/Personal/Vertrage.pdf.md")
        assert "Vertrag.pdf" not in result.text

    async def test_without_its_folder_a_restricted_namesake_loses_to_the_listable_one(self) -> None:
        twin = FileRow(file_name="Brandschutzkonzept.pdf", shelf="project", collection=RESTRICTED, folder="Personal")
        backend = _backend(restricted=[twin])
        result = await backend.read_file("/project/Brandschutzkonzept.pdf.md", pages="1")
        assert [hit.collection for hit in result.hits] == ["proj_a"]
        assert "Moved: /project/Brandschutzkonzept.pdf.md is now" not in result.text


class TestTheBlocks:
    async def test_one_block_per_page_with_the_citation_key_and_path(self) -> None:
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="2-3")
        assert result.status == "ok"
        assert [hit.citation_key for hit in result.hits] == [
            "Brandschutzkonzept.pdf, p.2",
            "Brandschutzkonzept.pdf, p.3",
        ]
        assert 'path "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md"' in result.text
        assert [passage.place for passage in passages(result.text)] == ["p.2", "p.3"]
        assert result.text.startswith("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md, pages 2-3 of 3.\n")

    async def test_a_body_is_the_page_verbatim_with_no_line_gutter(self) -> None:
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="2")
        assert result.hits[0].body == PAGES[2]
        assert "\n> 2.1 Rettungsweg\n> Der Fluchtweg" in result.text
        assert "@@ lines" not in result.text

    async def test_the_records_are_filed_and_collected(self) -> None:
        with collecting_facts() as facts:
            result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf", pages="1")
        assert [hit.citation_key for hit in facts.hits] == ["Brandschutzkonzept.pdf, p.1"]
        assert get_grounding_block(result.text) is not None

    async def test_a_bare_pdf_path_answers_with_the_text(self) -> None:
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf", pages="1")
        assert result.status == "ok" and "Brandschutzkonzept.pdf.md, page 1 of 3" in result.text

    async def test_a_stale_folder_still_resolves_and_says_where_the_file_is(self) -> None:
        result = await _backend().read_file("/project/Alt/Brandschutzkonzept.pdf.md", pages="1")
        assert "Moved: /project/Alt/Brandschutzkonzept.pdf.md is now /project/Gutachten/Brandschutz/" in result.text

    async def test_without_pages_the_opening_page_and_the_next_call(self, monkeypatch) -> None:
        async def no_outline(self, file):
            return ""

        monkeypatch.setattr(EstateBackend, "_outline", no_outline)
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md")
        assert [hit.page for hit in result.hits] == [1]
        assert 'Next: pages="2-3"' in result.text

    async def test_offset_on_a_paged_document_reads_the_pages_it_maps_to(self) -> None:
        result = await _backend().read_file(
            "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", offset=2, limit=2
        )
        assert [hit.page for hit in result.hits] == [2]
        assert "offset/limit were read as lines" in result.text

    async def test_a_text_file_is_read_in_lines_as_one_pageless_block(self) -> None:
        result = await _backend().read_file("/project/Notiz.txt", offset=1, limit=1)
        assert [(hit.page, hit.body, hit.citation_key) for hit in result.hits] == [(None, "b", "Notiz.txt")]
        assert "lines 2-2 of 3" in result.text and "Next: offset=2." in result.text

    async def test_a_page_a_text_file_does_not_have_is_said_and_one_it_has_is_not_the_whole_file(self) -> None:
        backend = _backend(page_reader=_page_reader({"Notiz.txt": {1: "a", 2: "b\nc"}}))

        beyond = await backend.read_file("/project/Notiz.txt", pages="3")
        assert beyond.status == "empty"
        assert beyond.text == "/project/Notiz.txt has 2 page(s); page(s) 3 do not exist."

        second = await backend.read_file("/project/Notiz.txt", pages="2")
        assert [hit.body for hit in second.hits] == ["b\nc"]
        assert "whole file." not in second.text and "That is page(s) 2 of 2." in second.text
        assert 'Next: pages="2", offset=1.' in (await backend.read_file("/project/Notiz.txt", pages="2", limit=1)).text

        for whole in ({}, {"pages": "1-2"}):
            assert "That is the whole file." in (await backend.read_file("/project/Notiz.txt", **whole)).text

    async def test_a_rebuilt_document_says_so(self) -> None:
        backend = _backend(page_reader=_page_reader({"Brandschutzkonzept.pdf": PAGES}, origin="chunks"))
        result = await backend.read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1")
        assert "Rebuilt from the search index" in result.text
        assert "the current version as last indexed, and page breaks inside a passage are approximate." in result.text

    async def test_a_drawing_page_says_it_is_a_reading_and_not_a_measurement(self) -> None:
        async def read(collection, file_name, *, wanted=None, document_id=None, opening=False):
            page = stored_pages.Page(number=1, text="Grundriss EG 1:100", source="vlm_reading")
            return stored_pages.PageText(pages=[page], origin="stored", page_count=1)

        backend = _backend(page_reader=read)
        result = await backend.read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1")
        assert result.hits[0].content_type == "drawing"
        assert "not its printed text. Read off, not measured" in result.text

    async def test_a_folder_is_not_a_file(self) -> None:
        result = await _backend().read_file("/project/Gutachten/")
        assert result.status == "error" and "is a folder" in result.text

    async def test_pages_past_the_end_say_how_many_there_are(self) -> None:
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="9")
        assert result.status == "empty" and "has 3 page(s)" in result.text


class TestTheLicenceOfARead:
    @pytest.fixture
    def asked(self, monkeypatch) -> list[tuple[str, bool]]:
        asked: list[tuple[str, bool]] = []

        def licence(collection, file_name, *, unindexed=None, document_id=None):
            asked.append((file_name, threading.current_thread() is threading.main_thread()))
            return LicenceTerms(licence_class=LICENSED)

        monkeypatch.setattr("knowledge_layer.estate.render.document_licence", licence)
        return asked

    async def test_several_pages_ask_the_store_once_and_off_the_event_loop(self, asked) -> None:
        result = await _backend().read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1-3")
        assert [hit.licence.licensed for hit in result.hits] == [True, True, True]
        assert asked == [("Brandschutzkonzept.pdf", False)]

    async def test_a_window_of_a_text_file_asks_off_the_event_loop_too(self, asked) -> None:
        result = await _backend().read_file("/project/Notiz.txt")
        assert [hit.licence.licensed for hit in result.hits] == [True]
        assert asked == [("Notiz.txt", False)]


class _Clauses:
    def __init__(self, stored: dict[str, str]) -> None:
        self.chunks = [
            Chunk(
                chunk_id=clause,
                content=text,
                score=0.7,
                file_name=BSK.file_name,
                page_number=3,
                display_citation=f"{BSK.file_name}, p.3",
                content_type=ContentType.TEXT,
                metadata={"clause_id": clause, "page_label": "3"},
            )
            for clause, text in stored.items()
        ]

    async def retrieve(self, query, collection_name, top_k, filters):
        return SimpleNamespace(chunks=list(self.chunks), success=True, error_message=None)


class TestAClauseOfAFile:
    PATH = "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md"

    async def _read(self, monkeypatch, clause: str, stored: dict[str, str]):
        monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: _Clauses(stored))
        return await _backend().read_file(self.PATH, clause=clause)

    async def test_it_brings_the_clauses_below_it(self, monkeypatch) -> None:
        stored = {"3.5": "Fluchtwege:", "3.5.1": "Höchstens 40 m.", "3.6": "Aufzüge."}
        result = await self._read(monkeypatch, "3.5", stored)
        assert [hit.body for hit in result.hits] == ["Fluchtwege:", "Höchstens 40 m."]

    async def test_the_label_a_result_showed_opens_it(self, monkeypatch) -> None:
        result = await self._read(monkeypatch, "Fluchtwege", {"-- BÜRO › Fluchtwege": "Ins Freie."})
        assert [hit.body for hit in result.hits] == ["Ins Freie."]
        assert f"{self.PATH}, clause Fluchtwege." in result.text


class TestPageAddresses:
    def test_the_three_spellings(self) -> None:
        assert parse_pages("3") == [3]
        assert parse_pages("3-5") == [3, 4, 5]
        assert parse_pages("3,7, 11") == [3, 7, 11]
        assert parse_pages(4) == [4]
        assert parse_pages(None) is None

    @pytest.mark.parametrize("raw", ["drei", "5-3", "0", "1-31"])
    def test_what_cannot_be_served_is_refused_with_the_rule(self, raw: str) -> None:
        with pytest.raises(PagesRefused):
            parse_pages(raw)

    def test_a_range_past_the_limit_is_refused_before_it_is_built(self) -> None:
        tracemalloc.start()
        try:
            with pytest.raises(PagesRefused):
                parse_pages("1-2000000")
            _now, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        assert peak < 1_000_000

    def test_lines_map_onto_the_pages_they_fall_on(self) -> None:
        pages = [stored_pages.Page(number=n, text="a\nb") for n in (1, 2, 3)]
        assert pages_for_lines(pages, 0, 2) == [1]
        assert pages_for_lines(pages, 1, 2) == [1, 2]


PAGE_TEXTS = "GET /v1/files/{id}/pages"


class TestStoredPages:
    @pytest.fixture
    def service(self, monkeypatch) -> StandIn:
        service = stand_in_file_service(monkeypatch)
        service.hold(pages=[page(number, text) for number, text in PAGES.items()])
        return service

    @staticmethod
    async def _locate(collection, file_name, document_id=None):
        return StoredFile(ORGANISATION, FILE_ID)

    @staticmethod
    async def _nothing(collection, file_name, document_id=None):
        return None

    async def test_the_pages_of_a_stored_document_are_the_file_services(self, service) -> None:
        text = await stored_pages.read_stored("proj_a", "B.pdf", locate=self._locate)

        assert text is not None and text.origin == "stored" and text.page_count == len(PAGES)
        assert [(one.number, one.text, one.source) for one in text.pages] == [
            (number, body, "text_layer") for number, body in PAGES.items()
        ]
        assert service.routes == [PAGE_TEXTS]
        assert service.asked[-1].path == f"/v1/files/{FILE_ID}/pages"
        assert service.asked[-1].headers["x-organization-id"] == ORGANISATION
        assert service.off_contract == []

    async def test_only_the_wanted_pages_are_asked_for(self, service) -> None:
        text = await stored_pages.read_stored("proj_a", "B.pdf", wanted={2}, locate=self._locate)

        assert text is not None and text.page_count == len(PAGES)
        assert [(one.number, one.text) for one in text.pages] == [(2, PAGES[2])]
        assert [asked.query for asked in service.asked_of(PAGE_TEXTS)] == [{"from": "2", "limit": "1"}]

    async def test_an_estate_read_without_pages_asks_for_the_opening_window_once(self, service, monkeypatch) -> None:
        service.hold(pages=[page(number, f"Seite {number}\n" + "Text " * 400) for number in range(1, 452)])
        monkeypatch.setattr(stored_pages, "_locate", self._locate)

        result = await _backend(page_reader=stored_pages.read_pages).read_file(
            "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md"
        )
        print(f"[measured] estate read: {len(service.asked)} service round trips, {service.sent} bytes")

        assert result.status == "ok" and "Seite 1" in result.text and "page 1 of 451" in result.text
        assert [asked.query for asked in service.asked] == [{"from": "1", "limit": str(stored_pages.OPENING_PAGES)}]
        assert service.sent < 50_000

    async def test_a_long_document_is_read_in_the_services_windows(self, service) -> None:
        service.hold(pages=[page(number, f"Seite {number}") for number in range(1, 452)])

        text = await stored_pages.read_stored("proj_a", "B.pdf", locate=self._locate)

        assert text is not None and [one.number for one in text.pages] == list(range(1, 452))
        assert [asked.query for asked in service.asked_of(PAGE_TEXTS)] == [
            {"from": "1", "limit": "200"},
            {"from": "201", "limit": "200"},
            {"from": "401", "limit": "200"},
        ]

    async def test_what_a_model_read_off_a_page_is_part_of_its_text(self, service) -> None:
        service.hold(
            pages=[
                page(1, "", kind="text", transcript="Gescanntes Schreiben"),
                page(2, "", kind="drawing", depicted="Grundriss EG mit Stiege"),
                page(3, "M 1:100", kind="drawing", depicted="Schnitt A-A"),
                page(4, "Raumbuch", kind="table"),
            ]
        )

        text = await stored_pages.read_stored("proj_a", "B.pdf", locate=self._locate)

        assert text is not None
        assert [(one.text, one.source, one.content_types, one.is_drawing) for one in text.pages] == [
            ("Gescanntes Schreiben", stored_pages.SOURCE_OCR, (), False),
            ("Grundriss EG mit Stiege", stored_pages.SOURCE_VLM_READING, ("drawing",), True),
            ("M 1:100\n\nSchnitt A-A", stored_pages.SOURCE_TEXT_LAYER, ("drawing",), True),
            ("Raumbuch", stored_pages.SOURCE_TEXT_LAYER, ("table",), False),
        ]

    async def test_a_file_without_pages_is_read_as_one_in_one_call(self, service) -> None:
        service.hold(data=b"ISO-10303-21;", media="application/x-step")

        text = await stored_pages.read_stored("proj_a", "Modell.ifc", locate=self._locate)

        assert text is not None and text.pages == [] and text.page_count == 0
        assert service.routes == [PAGE_TEXTS]

    async def test_a_document_no_file_is_stored_for_is_rebuilt_from_the_chunks(self, service) -> None:
        def chunks(collection, file_name, document_id=None):
            return [(1, "Seite eins", {}), (1, "noch eins", {}), (2, "Seite zwei", {"content_type": "drawing"})]

        text = await stored_pages.read_pages("proj_a", "B.pdf", locate=self._nothing, read_chunks=chunks)

        assert text is not None and text.rebuilt
        assert [(p.number, p.text) for p in text.pages] == [(1, "Seite eins\n\nnoch eins"), (2, "Seite zwei")]
        assert text.pages[1].is_drawing
        assert service.asked == []

    async def test_a_file_service_that_is_down_is_an_outage_and_never_the_chunks(self, service) -> None:
        service.down = True
        rebuilt: list[str] = []

        def chunks(collection, file_name, document_id=None):
            rebuilt.append(file_name)
            return [(1, "Seite eins", {})]

        with pytest.raises(file_service.FileServiceRefusedError):
            await stored_pages.read_pages("proj_a", "B.pdf", locate=self._locate, read_chunks=chunks)
        assert rebuilt == []

    async def test_the_reader_says_the_outage_instead_of_an_empty_document(self, service, monkeypatch) -> None:
        service.down = True
        monkeypatch.setattr(stored_pages, "_locate", self._locate)

        result = await _backend(page_reader=stored_pages.read_pages).read_file(
            "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1"
        )

        assert result.status == "error"
        assert service.routes == [PAGE_TEXTS]


async def _async(value):
    return value


class TestTwoNamesakes:
    @pytest.fixture
    def namesakes(self, monkeypatch):
        from knowledge_layer_testing import estate_read as harness

        rows = [
            FileRow(file_name="Plan.pdf", shelf="project", collection="proj_a", folder="Einreichung", document_id="eg"),
            FileRow(file_name="Plan.pdf", shelf="project", collection="proj_a", folder="Ausführung", document_id="og"),
        ]
        monkeypatch.setitem(harness.ROWS, "org_a", rows)
        return harness._backend(page_reader=_page_reader({"Plan.pdf": {1: "Grundriss"}}))

    async def test_a_path_whose_folder_holds_neither_asks_which_one_is_meant(self, namesakes) -> None:
        result = await namesakes.read_file("/project/Alt/Plan.pdf.md", pages="1")

        assert result.status == "error"
        assert "/project/Einreichung/Plan.pdf.md" in result.text and "/project/Ausführung/Plan.pdf.md" in result.text
        assert "Moved:" not in result.text

    async def test_the_path_of_one_namesake_reads_that_one(self, namesakes) -> None:
        result = await namesakes.read_file("/project/Ausführung/Plan.pdf.md", pages="1")

        assert result.status == "ok"
        assert [hit.document_id for hit in result.hits] == ["og"]

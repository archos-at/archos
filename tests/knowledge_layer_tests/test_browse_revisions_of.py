from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from knowledge_layer.browse import MAX_CHAIN_CHANGE_CHARS
from knowledge_layer.browse import MAX_CHAIN_LINES
from knowledge_layer.browse import ListFilesConfig
from knowledge_layer.browse import file_rows
from knowledge_layer.browse import list_files
from knowledge_layer.browse import render_revisions
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer_testing.vector_store import reads_as_an_office  # noqa: F401 - a read names its office

from agent.common.source_kinds import Shelf
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.scoping import ScopedCollection
from agent.knowledge.turn_inventory import set_turn_documents

pytestmark = pytest.mark.usefixtures("reads_as_an_office")


def _doc(name: str, *, shelf: str = "project", **extra) -> AvailableDocument:
    return AvailableDocument(
        file_name=name,
        collection="proj_1" if shelf == "project" else f"{shelf}_1",
        shelf=shelf,
        summary=f"Zusammenfassung von {name}",
        added_at=extra.pop("added_at", "2026-08-01"),
        **extra,
    )


def _floor_plan():
    return file_rows(
        [
            _doc("EG_Grundriss.pdf", added_at="2026-07-01"),
            _doc("EG_Grundriss_Index_B.pdf", added_at="2026-08-10"),
            _doc(
                "EG_Grundriss_Index_C_2026-08-14.pdf",
                added_at="2026-08-15",
                change_summary="- Wand in Achse 3 um 12 cm versetzt\n- Tür T3 neu",
                change_basis="EG_Grundriss_Index_B.pdf",
            ),
            _doc("Schnitt_AA.pdf"),
        ]
    )


def _numbered(text: str) -> list[str]:
    return [line for line in text.splitlines() if line[:1].isdigit() and ". " in line[:4]]


def _names(text: str) -> list[str]:
    return [line.split(". ", 1)[1].split(" · ")[0] for line in _numbered(text)]


class TestTheChain:
    def test_it_lists_every_revision_newest_first_whichever_one_is_named(self):
        for asked in ("EG_Grundriss.pdf", "EG_Grundriss_Index_B.pdf", "EG_Grundriss_Index_C_2026-08-14.pdf"):
            assert _names(render_revisions(_floor_plan(), asked)) == [
                "EG_Grundriss_Index_C_2026-08-14.pdf",
                "EG_Grundriss_Index_B.pdf",
                "EG_Grundriss.pdf",
            ]

    def test_each_line_carries_the_index_and_date_read_from_the_name_and_the_upload_date(self):
        lines = _numbered(render_revisions(_floor_plan(), "EG_Grundriss_Index_B.pdf"))

        assert "Index C · 14.08.2026" in lines[0] and "uploaded 2026-08-15" in lines[0]
        assert "Index B" in lines[1] and "uploaded 2026-08-10" in lines[1]
        assert "no Index and no date in the name" in lines[2]

    def test_the_change_line_sits_on_the_newer_revision_and_names_what_it_compares_against(self):
        lines = _numbered(render_revisions(_floor_plan(), "EG_Grundriss_Index_B.pdf"))

        assert "changed against EG_Grundriss_Index_B.pdf: Wand in Achse 3 um 12 cm versetzt; Tür T3 neu" in lines[0]
        assert "no change note stored" in lines[1]

    def test_the_current_revision_is_marked_and_a_name_reading_is_said_to_be_one(self):
        lines = _numbered(render_revisions(_floor_plan(), "EG_Grundriss.pdf"))

        assert "current Fassung (by file name)" in lines[0]
        assert "older Fassung (by file name)" in lines[1]

    def test_a_different_document_is_not_in_the_chain(self):
        assert "Schnitt_AA.pdf" not in render_revisions(_floor_plan(), "EG_Grundriss.pdf")

    def test_a_pdf_and_a_dwg_of_one_revision_are_not_versions_of_each_other(self):
        rows = file_rows([_doc("Plan_Index_A.pdf"), _doc("Plan_Index_B.pdf"), _doc("Plan_Index_B.dwg")])

        assert _names(render_revisions(rows, "Plan_Index_A.pdf")) == ["Plan_Index_B.pdf", "Plan_Index_A.pdf"]

    def test_the_change_is_long_enough_to_answer_from_and_still_bounded(self):
        rows = file_rows(
            [
                _doc("P_Index_A.pdf"),
                _doc("P_Index_B.pdf", change_summary="- " + "x" * 2000, change_basis="P_Index_A.pdf"),
            ]
        )

        line = _numbered(render_revisions(rows, "P_Index_A.pdf"))[0]
        change = line.split("changed against P_Index_A.pdf: ")[1].split(" · ")[0]
        assert 160 < len(change) <= MAX_CHAIN_CHANGE_CHARS and change.endswith("…")

    def test_a_long_chain_is_counted_not_dumped(self):
        names = [f"Plan_Index_{n}.pdf" for n in range(1, MAX_CHAIN_LINES + 6)]
        text = render_revisions(file_rows([_doc(name) for name in names]), names[0])

        assert len(_numbered(text)) == MAX_CHAIN_LINES
        assert "and 5 more, older Fassungen" in text


class TestAConfirmedLinkAcrossFileNames:
    def _rows(self):
        return file_rows(
            [
                _doc("Statik alt.pdf", superseded_by="Statik neu.pdf"),
                _doc(
                    "Statik neu.pdf",
                    superseded_by="Statik final.pdf",
                    change_summary="- Bewehrung 12 mm",
                    change_basis="Statik alt.pdf",
                ),
                _doc("Statik final.pdf", change_summary="- Lift neu", change_basis="Statik neu.pdf"),
                _doc("Baubeschreibung.pdf"),
            ]
        )

    def test_it_joins_files_that_share_no_name_and_orders_them_by_the_links(self):
        for asked in ("Statik alt.pdf", "Statik neu.pdf", "Statik final.pdf"):
            assert _names(render_revisions(self._rows(), asked)) == [
                "Statik final.pdf",
                "Statik neu.pdf",
                "Statik alt.pdf",
            ]

    def test_it_says_which_links_a_person_confirmed(self):
        lines = _numbered(render_revisions(self._rows(), "Statik alt.pdf"))

        assert "replaces Statik neu.pdf (confirmed)" in lines[0]
        assert (
            "replaced by Statik final.pdf (confirmed)" in lines[1] and "replaces Statik alt.pdf (confirmed)" in lines[1]
        )
        assert "replaced by Statik neu.pdf (confirmed)" in lines[2]
        assert "changed against Statik neu.pdf: Lift neu" in lines[0]

    def test_a_confirmed_link_beats_what_the_names_say(self):
        rows = file_rows(
            [
                _doc("Grundriss_Index_B.pdf", superseded_by="Grundriss_Index_A.pdf"),
                _doc("Grundriss_Index_A.pdf"),
            ]
        )

        assert _names(render_revisions(rows, "Grundriss_Index_A.pdf")) == [
            "Grundriss_Index_A.pdf",
            "Grundriss_Index_B.pdf",
        ]

    def test_a_link_to_a_file_outside_the_rows_joins_nothing(self):
        text = render_revisions(file_rows([_doc("alt.pdf", superseded_by="weg.pdf")]), "alt.pdf")

        assert "only this one Fassung" in text
        assert "weg.pdf" not in text

    def test_a_loop_the_store_refuses_still_terminates(self):
        rows = file_rows([_doc("a.pdf", superseded_by="b.pdf"), _doc("b.pdf", superseded_by="a.pdf")])

        assert sorted(_names(render_revisions(rows, "a.pdf"))) == ["a.pdf", "b.pdf"]

    def test_the_chain_crosses_folders(self):
        rows = file_rows(
            [
                _doc("Statik alt.pdf", folder_path="alt", superseded_by="Statik neu.pdf"),
                _doc("Statik neu.pdf", folder_path="Statik"),
            ]
        )

        assert len(_names(render_revisions(rows, "Statik neu.pdf"))) == 2


class TestTheTitleBlock:
    def _rows(self):
        return file_rows(
            [
                _doc("Schnitt final.pdf", revision_facts={"document_number": "A-201", "revision": "D"}),
                _doc(
                    "Schnitt Entwurf.pdf",
                    revision_facts={"document_number": "a 201", "revision": "C", "revision_date": "2026-05-02"},
                ),
                _doc("Schnitt anders.pdf", revision_facts={"document_number": "A-999", "revision": "A"}),
            ]
        )

    def test_files_that_share_no_name_are_joined_on_the_plan_number(self):
        assert _names(render_revisions(self._rows(), "Schnitt Entwurf.pdf")) == [
            "Schnitt final.pdf",
            "Schnitt Entwurf.pdf",
        ]

    def test_the_sheet_decides_which_is_newer_and_the_line_says_so(self):
        lines = _numbered(render_revisions(self._rows(), "Schnitt final.pdf"))

        assert "current Fassung (by Plankopf)" in lines[0] and "older Fassung (by Plankopf)" in lines[1]
        assert "Plankopf: Nr. a 201, Index C, Stand 02.05.2026" in lines[1]

    def test_the_sheet_beats_the_index_in_the_name(self):
        rows = file_rows(
            [
                _doc("Plan_Index_A.pdf", revision_facts={"document_number": "B-100", "revision": "C"}),
                _doc("Plan_Index_B.pdf", revision_facts={"document_number": "B-100", "revision": "A"}),
            ]
        )

        assert _names(render_revisions(rows, "Plan_Index_B.pdf")) == ["Plan_Index_A.pdf", "Plan_Index_B.pdf"]

    def test_a_chain_without_complete_sheets_falls_back_to_the_names(self):
        rows = file_rows(
            [
                _doc("Plan_Index_A.pdf", revision_facts={"document_number": "B-100", "revision": "C"}),
                _doc("Plan_Index_B.pdf"),
            ]
        )

        text = render_revisions(rows, "Plan_Index_B.pdf")
        assert _names(text) == ["Plan_Index_B.pdf", "Plan_Index_A.pdf"]
        assert "by file name" in text and "by Plankopf" not in text


class TestAskingForTheName:
    def test_an_exact_name_is_found_whatever_its_case(self):
        rows = file_rows([_doc("Plan.pdf"), _doc("Plan_Index_B.pdf"), _doc("Plan_Index_C.pdf")])

        assert _names(render_revisions(rows, "plan.PDF")) == ["Plan_Index_C.pdf", "Plan_Index_B.pdf", "Plan.pdf"]

    def test_the_title_a_reader_sees_finds_the_document_too(self):
        rows = file_rows([_doc("a_Index_A.pdf", display_title="Grundriss EG"), _doc("a_Index_B.pdf")])

        assert _names(render_revisions(rows, "Grundriss EG")) == ["a_Index_B.pdf", "a_Index_A.pdf"]

    def test_the_words_of_a_name_find_the_document_whatever_the_umlaut_spelling(self):
        rows = file_rows([_doc("Müller_Statik_Index_A.pdf"), _doc("Müller_Statik_Index_B.pdf")])

        assert len(_names(render_revisions(rows, "mueller statik"))) == 2

    def test_a_name_that_matches_two_documents_asks_for_the_exact_one(self):
        text = render_revisions(_floor_plan(), "pdf")

        assert "2 different documents" in text
        assert "revisions_of=" in text and not _numbered(text)

    def test_a_name_that_matches_nothing_points_at_the_name_filter(self):
        text = render_revisions(_floor_plan(), "Fundament")

        assert "name_contains" in text and not _numbered(text)

    def test_a_document_with_no_other_revision_says_so_and_shows_its_one_line(self):
        text = render_revisions(_floor_plan(), "Schnitt_AA.pdf")

        assert "only this one Fassung" in text
        assert _names(text) == ["Schnitt_AA.pdf"]

    def test_a_reupload_under_the_same_name_is_told_apart_from_another_file(self):
        rows = file_rows([_doc("Statik.pdf", change_summary="- Lift neu", change_basis="Statik.pdf")])

        line = _numbered(render_revisions(rows, "Statik.pdf"))[0]
        assert "previous upload (same file name): Lift neu" in line

    def test_a_file_replaced_in_place_reads_as_one_file_with_an_earlier_upload(self):
        rows = file_rows([_doc("Statik.pdf", change_summary="- Lift neu", change_basis="Statik.pdf")])

        text = render_revisions(rows, "Statik.pdf")

        assert "only this one Fassung" not in text
        assert text.splitlines()[0].endswith(
            ": one file, uploaded again under the same name; the row is its current Fassung, the earlier upload is "
            "not listed."
        )
        assert "compares it with its previous upload under the same name" in text
        assert _names(text) == ["Statik.pdf"]


class TestOnlyWhatTheTurnMayList:
    def _rows(self):
        return file_rows(
            [
                _doc("Plan_Index_A.pdf"),
                _doc("Plan_Index_B.pdf"),
                _doc("Plan_Index_C.pdf", shelf="office_shelf"),
                _doc("Plan_Index_D.pdf", shelf="base"),
            ]
        )

    def test_a_revision_on_another_collection_is_not_joined(self):
        assert _names(render_revisions(self._rows(), "Plan_Index_A.pdf")) == ["Plan_Index_B.pdf", "Plan_Index_A.pdf"]

    def test_the_base_corpus_is_listed_only_when_asked_for(self):
        assert not _numbered(render_revisions(self._rows(), "Plan_Index_D.pdf"))
        assert _names(render_revisions(self._rows(), "Plan_Index_D.pdf", shelf="base")) == ["Plan_Index_D.pdf"]

    def test_a_turn_restricted_to_one_shelf_chains_only_that_shelf(self):
        text = render_revisions(self._rows(), "Plan_Index_C.pdf", default_shelves=("office_shelf",))

        assert _names(text) == ["Plan_Index_C.pdf"]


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
        lambda: [ScopedCollection("proj_1", Shelf.PROJECT), ScopedCollection("archiv_1", Shelf.OFFICE_SHELF)],
    )
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda collections: {})
    set_turn_documents(
        [
            _doc("Plan_Index_A.pdf"),
            _doc("Plan_Index_B.pdf", change_summary="- Wand neu", change_basis="Plan_Index_A.pdf"),
            _doc("Plan_Index_A.pdf", shelf="office_shelf"),
        ]
    )
    yield
    set_turn_documents(None)


class TestTheTool:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_it_returns_the_chain_instead_of_a_listing(self, scope):
        text = await self._call(revisions_of="Plan_Index_A.pdf", shelf="project")

        assert _names(text) == ["Plan_Index_B.pdf", "Plan_Index_A.pdf"]
        assert "changed against Plan_Index_A.pdf: Wand neu" in text
        assert "file(s) on" not in text

    async def test_every_other_filter_is_ignored(self, scope):
        text = await self._call(
            revisions_of="Plan_Index_A.pdf",
            shelf="project",
            folder="gibt-es-nicht",
            doc_class="ungueltig",
            sort="name",
            added_since="gestern",
        )

        assert _names(text) == ["Plan_Index_B.pdf", "Plan_Index_A.pdf"]

    async def test_a_name_on_two_shelves_is_two_documents_and_is_not_merged(self, scope):
        text = await self._call(revisions_of="Plan_Index_A.pdf")

        assert "2 different documents" in text

    async def test_a_shelf_the_turn_did_not_ask_for_is_refused_as_the_listing_does(self, scope, monkeypatch):
        monkeypatch.setattr("agent.common.focus_file.get_turn_shelves", lambda: frozenset({"project"}))

        text = await self._call(revisions_of="Plan_Index_A.pdf", shelf="office_shelf")

        assert "limits this question" in text and not _numbered(text)

    async def test_a_restricted_folders_revision_is_not_named(self, scope):
        restricted = "proj_1_r0123456789ab"
        set_turn_documents(
            [
                _doc("Gehalt_Index_A.pdf"),
                AvailableDocument(file_name="Gehalt_Index_B.pdf", collection=restricted, shelf="project"),
            ]
        )

        text = await self._call(revisions_of="Gehalt_Index_A.pdf", shelf="project")

        assert _names(text) == ["Gehalt_Index_A.pdf"]
        assert "Gehalt_Index_B.pdf" not in text

    async def test_a_blank_argument_is_an_ordinary_listing(self, scope):
        text = await self._call(revisions_of="  ", shelf="project")

        assert "2 file(s) on Projektwissen" in text


def _page(file_name: str, n: int, text: str):
    from knowledge_layer_testing.vector_store import record

    return record(text, file_name, page_label=str(n), content_type="text")


@pytest.fixture
def stored(monkeypatch, qdrant_store):  # noqa: ARG001 - the store the compare reads
    from knowledge_layer_testing.vector_store import write

    write(
        "proj_1",
        [
            _page("Plan_Index_A.pdf", 1, "Deckblatt"),
            _page("Plan_Index_A.pdf", 2, "Fluchtweglänge 38 m"),
            _page("Plan_Index_B.pdf", 1, "Deckblatt"),
            _page("Plan_Index_B.pdf", 2, "Fluchtweglänge 42 m"),
        ],
    )
    noted: list[set[str]] = []
    monkeypatch.setattr(
        "agent.knowledge.restricted_use.note_collections_read", lambda collections: noted.append(set(collections))
    )
    return noted


class TestComparing:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_the_previous_revision_by_default_says_what_moved(self, scope, stored):
        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="vorige", shelf="project")

        assert "„Plan_Index_A.pdf“ (older) → „Plan_Index_B.pdf“ (newer)" in text
        assert "Page 2: Values: Fluchtweglänge 38 m → 42 m." in text
        assert "Wand neu" in text

    async def test_a_comparison_settles_as_an_answer_and_a_refused_one_as_an_error(self, scope, stored, monkeypatch):
        shown: list = []
        monkeypatch.setattr("agent.common.turn_status.get_stream_writer", lambda: shown.append)

        for other in ("vorige", "Schnitt.pdf"):
            await self._call(revisions_of="Plan_Index_B.pdf", compare_to=other, shelf="project")

        assert [body.step.status for body in shown] == ["running", "ok", "running", "error"]

    async def test_the_order_follows_the_chain_not_the_arguments(self, scope, stored):
        text = await self._call(revisions_of="Plan_Index_A.pdf", compare_to="Plan_Index_B.pdf", shelf="project")
        assert "„Plan_Index_A.pdf“ (older) → „Plan_Index_B.pdf“ (newer)" in text

    async def test_reading_both_files_is_reported_for_the_admission(self, scope, stored):
        await self._call(revisions_of="Plan_Index_B.pdf", compare_to="vorige", shelf="project")
        assert stored == [{"proj_1"}]

    async def test_a_name_that_is_no_file_is_refused_with_the_chain(self, scope, stored):
        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="Schnitt.pdf", shelf="project")
        assert "is neither a Fassung of this document nor another file on Projektwissen" in text
        assert "Plan_Index_A.pdf" in text
        assert stored == []

    async def test_a_version_of_one_file_is_sent_to_reading_it_not_called_missing(self, scope, stored):
        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="Plan_Index_B.pdf@v2", shelf="project")
        assert '"Plan_Index_B.pdf@v2" is a version of one file' in text
        assert 'read_file("Plan_Index_B.pdf@v2")' in text
        assert "`document-version-get` `view: diff`" in text
        assert "is neither a Fassung" not in text
        assert stored == []

    async def test_a_document_with_one_revision_has_nothing_to_compare(self, scope, stored):
        text = await self._call(revisions_of="Plan_Index_A.pdf", compare_to="vorige", shelf="office_shelf")
        assert "no previous Fassung" in text

    async def test_identical_revisions_with_several_chunks_on_a_page_compare_as_unchanged(
        self,
        scope,
        qdrant_store,  # noqa: ARG002
    ):
        from knowledge_layer_testing.vector_store import write

        lines = [f"Zeile {i}: Brandabschnitt {i} hat Feuerwiderstand REI {30 + i}" for i in range(8)]
        for name in ("Plan_Index_A.pdf", "Plan_Index_B.pdf"):
            records = [_page(name, 1, line) for line in lines]
            for ordinal, record in enumerate(records):
                record.ordinal = ordinal
            write("proj_1", records)

        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="vorige", shelf="project")

        assert "Pages: 1 → 1; 1 unchanged, 0 changed." in text
        assert "In the read content the two files do not differ." in text

    async def test_an_unreachable_index_is_said_as_one_never_as_not_in_the_index(self, scope, stored, monkeypatch):
        from knowledge_layer.vector_store import store as store_module

        from agent.common.tool_calls import FETCH_FAILED_MARKER

        def down(*_args, **_kwargs):
            raise ConnectionError("qdrant down")

        monkeypatch.setattr(store_module.QdrantStore, "scroll", down)

        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="vorige", shelf="project")

        assert text.startswith(FETCH_FAILED_MARKER)
        assert "not reachable" in text
        assert "is not in the index" not in text
        assert stored == []

    async def test_a_file_the_index_does_not_hold_is_said_not_compared(self, scope, qdrant_store):  # noqa: ARG002
        text = await self._call(revisions_of="Plan_Index_B.pdf", compare_to="vorige", shelf="project")
        assert "is not in the index" in text


def _table(file_name: str, rows: list[list[str]]):
    from knowledge_layer_testing.vector_store import record

    body = "\n".join("| " + " | ".join(row) + " |" for row in rows)
    locator = f"Raumliste: Zeilen 2-{len(rows) + 1}"
    text = f"Tabellenblatt „Raumliste“, {locator}\n\n| Nr. | Raum | Fläche |\n|---|---|---|\n{body}"
    return record(text, file_name, page_label="Raumliste", content_type="table", clause_id=locator, chunking="table")


@pytest.fixture
def two_documents(monkeypatch, qdrant_store):  # noqa: ARG001 - the store the compare reads
    from knowledge_layer_testing.vector_store import record
    from knowledge_layer_testing.vector_store import write

    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("proj_1", Shelf.PROJECT)],
    )
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda collections: {})
    set_turn_documents(
        [
            _doc("Raumliste Entwurf.xlsx"),
            _doc("Raumprogramm Bauherr.xlsx"),
            _doc("Raumprogramm Nutzer.xlsx"),
            _doc("Baubeschreibung.pdf"),
            _doc("OENORM B 1600.pdf"),
        ]
    )
    write(
        "proj_1",
        [
            _table("Raumliste Entwurf.xlsx", [["1.01", "Wohnen", "23,40"], ["1.02", "Küche", "9,80"]]),
            _table("Raumprogramm Bauherr.xlsx", [["1.01", "Wohnen", "25,00"], ["1.03", "Bad", "5,00"]]),
            _page("Baubeschreibung.pdf", 1, "Wohnen 23,40 m²"),
            record("Türbreite 90 cm", "OENORM B 1600.pdf", content_type="text", licence_class="licensed"),
        ],
    )
    noted: list[set[str]] = []
    monkeypatch.setattr(
        "agent.knowledge.restricted_use.note_collections_read", lambda collections: noted.append(set(collections))
    )
    yield noted
    set_turn_documents(None)


class TestComparingTwoDifferentDocuments:
    async def _call(self, **kwargs) -> str:
        async with list_files(ListFilesConfig(), _builder()) as info:
            return await info.single_fn(info.input_schema(**kwargs))

    async def test_two_lists_are_compared_row_by_row_in_the_order_asked(self, two_documents):
        text = await self._call(revisions_of="Raumliste Entwurf.xlsx", compare_to="Raumprogramm Bauherr.xlsx")

        assert "two different documents, first „Raumliste Entwurf.xlsx“ → second „Raumprogramm Bauherr.xlsx“" in text
        assert "- Row „1.01“: Fläche 23,40 → 25,00." in text
        assert "- Only in „Raumliste Entwurf.xlsx“: row „1.02“" in text
        assert "- Only in „Raumprogramm Bauherr.xlsx“: row „1.03“" in text
        assert "(older)" not in text and "„Vergleichen“" not in text
        assert two_documents == [{"proj_1"}]

    async def test_a_name_that_fits_several_files_is_asked_for_exactly(self, two_documents):
        text = await self._call(revisions_of="Raumliste Entwurf.xlsx", compare_to="Raumprogramm")

        assert "matches several files on" in text
        assert "Raumprogramm Bauherr.xlsx" in text and "Raumprogramm Nutzer.xlsx" in text
        assert two_documents == []

    async def test_a_licensed_copy_is_not_printed_line_by_line(self, two_documents):
        text = await self._call(revisions_of="Baubeschreibung.pdf", compare_to="OENORM B 1600.pdf")

        assert "is a licensed copy" in text
        assert "Türbreite" not in text
        assert two_documents == []

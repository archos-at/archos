from __future__ import annotations

import re

import pytest
from knowledge_layer import stored_pages
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import GrepRefused
from knowledge_layer.estate import compile_query
from knowledge_layer.estate.files import estate_file
from knowledge_layer_testing.estate_grep import COLLECTION
from knowledge_layer_testing.estate_grep import OFFICE
from knowledge_layer_testing.estate_grep import PROJECT
from knowledge_layer_testing.estate_grep import REPORT
from knowledge_layer_testing.estate_grep import Retriever
from knowledge_layer_testing.estate_grep import _backend
from knowledge_layer_testing.estate_grep import _chunks
from knowledge_layer_testing.estate_grep import _report_row
from knowledge_layer_testing.estate_grep import _setup  # noqa: F401 - autouse fixture

from agent.common import turn_status
from agent.common.tool_facts import collecting_facts


def _occurrences_in_pages(word: str) -> int:
    file = next(f for f in PROJECT.files if f.name == REPORT)
    return sum(len(re.findall(word, page, re.IGNORECASE)) for page in file.pages)


BACKTRACKING = r"Fluchtweg(\s|\w|\s\w)*;"
SHORT_HIT = "Fluchtweg im EG;"
ENDLESS = f"Der Fluchtweg {'führt ins Freie ' * 40}."


def _passage(text: str):
    return _chunks()[0].model_copy(update={"content": text})


def _settled_searches(monkeypatch):
    emitted = []
    monkeypatch.setattr(turn_status, "emit_step", lambda step, started=False, **_: emitted.append(step))
    return lambda: [step for step in emitted if step.kind == "action" and step.status != "running"]


class TestCounts:
    async def test_a_count_is_each_place_once(self) -> None:
        retriever = Retriever({COLLECTION: _chunks()})
        result = await _backend(retriever).grep("Fluchtweg")
        expected = _occurrences_in_pages("Fluchtweg")
        assert expected > 0
        assert f"{expected} occurrence" in result.text
        assert "Brandschutzkonzept_Hubergasse14.pdf.md:" in result.text and "p." in result.text
        assert "files searched" in result.text and "hyphenation folded" in result.text
        assert "Citation:" not in result.text, "files_with_matches is an index"

    async def test_the_stored_page_text_decides_when_there_is_some(self) -> None:
        def stored(collection, file_name):
            page = stored_pages.Page(number=3, text="Der Fluchtweg führt ins Freie.")
            return stored_pages.PageText(pages=[page], origin="stored", page_count=14)

        result = await _backend(Retriever({COLLECTION: _chunks()}), stored=stored).grep("Fluchtweg")
        assert "1 occurrence in 1 file" in result.text and "1× p.3" in result.text

    async def test_count_mode_and_a_complete_no(self) -> None:
        backend = _backend(Retriever({COLLECTION: _chunks()}))
        counted = await backend.grep("Fluchtweg", output_mode="count")
        assert re.search(r"Brandschutzkonzept_Hubergasse14\.pdf\.md: \d+$", counted.text, re.MULTILINE)
        missing = await backend.grep("Sprinklerzentrale")
        assert missing.text.startswith('No match for "Sprinklerzentrale" in 2 files of every place.')
        assert "A solid no for the WORDING" in missing.text


class TestContent:
    async def test_content_is_citable_pages_with_their_path(self) -> None:
        with collecting_facts() as facts:
            result = await _backend(Retriever({COLLECTION: _chunks()})).grep(
                "Fluchtweg", output_mode="content", context=1
            )
        assert result.hits and all(hit.citation_key.startswith(f"{REPORT}, p.") for hit in result.hits)
        assert all(hit.path and hit.path.endswith(f"{REPORT}.md") for hit in result.hits)
        assert 'path "/project/' in result.text
        assert "\nLines around the matches:\n" in result.text and "#page=" in result.text
        assert [hit.citation_key for hit in facts.hits] == [hit.citation_key for hit in result.hits]
        assert len({hit.page for hit in result.hits}) == len(result.hits), "one block per page"

    async def test_the_lines_around_the_matches_are_quoted(self) -> None:
        result = await _backend(Retriever({COLLECTION: _chunks()})).grep("Fluchtweg", output_mode="content", context=1)
        [_head, *lines, note] = result.text[result.text.index("Lines around the matches:") :].splitlines()
        places = [line for line in lines if not line.startswith(">")]
        assert places and all("#page=" in line for line in places)
        assert len(places) < len(lines) and note.startswith("Cite the passages above")


class TestNeverASilentNo:
    async def test_a_failed_collection_makes_it_incomplete_not_no(self) -> None:
        retriever = Retriever({COLLECTION: _chunks()}, fail={OFFICE})
        result = await _backend(retriever).grep("Sprinklerzentrale")
        assert "No match" in result.text and "in what could be searched" in result.text
        assert "incomplete: /office not searched (the store did not answer)." in result.text
        assert "NOT a no" in result.text
        assert "A solid no" not in result.text

    async def test_a_regex_scan_that_ran_out_of_time_is_named(self) -> None:
        retriever = Retriever({COLLECTION: _chunks()}, deadline={OFFICE})
        result = await _backend(retriever).grep(r"Flucht\w+", mode="regex")
        assert "INCOMPLETE" in result.text and "incomplete: /office not searched to the end" in result.text

    async def test_a_place_with_no_file_this_turn_can_read_is_no_no(self) -> None:
        backend = _backend(Retriever({COLLECTION: _chunks()}))
        result = await backend.grep("Gänge", path="/law/oib/")
        assert result.text.startswith('Nothing was searched for "Gänge": /law/oib holds no file this turn can read.')
        assert "NOT a no" in result.text and "solid no" not in result.text

    async def test_a_regex_that_backtracks_on_a_passage_is_refused(self, monkeypatch) -> None:
        settled = _settled_searches(monkeypatch)
        result = await _backend(Retriever({COLLECTION: [_passage(f"{SHORT_HIT}\n\n{ENDLESS}")]})).grep(
            BACKTRACKING, mode="regex"
        )
        assert result.status == "error"
        assert "`pattern` is too costly" in result.text and "NOT a result" in result.text
        assert settled()[-1].status == "error"

    async def test_a_page_the_regex_backtracks_on_leaves_the_passage_that_matched(self) -> None:
        def stored(collection, file_name):
            page = stored_pages.Page(number=3, text=f"{SHORT_HIT}\n\n{ENDLESS}")
            return stored_pages.PageText(pages=[page], origin="stored", page_count=14)

        backend = _backend(Retriever({COLLECTION: [_passage(SHORT_HIT)]}), stored=stored)
        found = await backend.grep(BACKTRACKING, mode="regex")
        assert "1 occurrence in 1 file" in found.text and "No match" not in found.text
        wrapped = _backend(Retriever({COLLECTION: [_passage(f"{ENDLESS[:-1]}\nEG;")]}))
        assert (await wrapped.grep(BACKTRACKING, output_mode="content", mode="regex")).hits
        dated = await backend.grep(BACKTRACKING, mode="regex", path=f"{estate_file(_report_row()).path}@v2")
        assert dated.status == "error" and "`pattern` is too costly" in dated.text

    async def test_every_store_down_is_an_error_and_says_nothing_was_searched(self) -> None:
        retriever = Retriever({}, fail={COLLECTION, OFFICE})
        result = await _backend(retriever).grep("Fluchtweg")
        assert result.status == "error" and "NOT a no" in result.text


class TestScope:
    async def test_a_path_asks_only_its_mount(self) -> None:
        retriever = Retriever({COLLECTION: _chunks()})
        await _backend(retriever).grep("Fluchtweg", path="/office/")
        assert retriever.asked == [OFFICE]

    async def test_a_restricted_folder_reads_as_a_folder_that_does_not_exist(self) -> None:
        backend = _backend(Retriever({COLLECTION: _chunks()}))
        secret = FileRow(file_name="Vertrag.pdf", shelf="project", collection="proj_1_r0123456789ab", folder="Personal")

        async def restricted():
            return [secret]

        backend._restricted_search_loader = restricted
        hidden = await backend.grep("Gehalt", path="/project/Personal/")
        absent = await backend.grep("Gehalt", path="/project/Persona/")
        assert hidden.text.replace("Personal", "X") == absent.text.replace("Persona", "X")

    async def test_the_action_row_is_a_search_with_its_mode(self, monkeypatch) -> None:
        settled = _settled_searches(monkeypatch)
        await _backend(Retriever({COLLECTION: _chunks()})).grep(r"Flucht\w+", mode="regex")
        last = settled()[-1]
        assert last.verb == "search" and last.mode == "regex"
        assert last.counts.hits and last.counts.searched == 2


class TestThePattern:
    def test_exact_folds_and_a_short_one_is_a_whole_word(self) -> None:
        assert compile_query("Brandabschnitt 3", "exact", False).compiled.search("BRANDABSCHNITT\n3")
        short = compile_query("EG", "exact", False).compiled
        assert short.search("im EG links") and not short.search("Steg")
        assert compile_query("Strasse", "exact", False).compiled.search("Straße")

    @pytest.mark.parametrize("pattern, mode", [("x", "exact"), ("(", "regex"), ("a*", "regex"), ("Flucht", "meaning")])
    def test_what_cannot_run_is_refused_with_the_rule(self, pattern: str, mode: str) -> None:
        with pytest.raises(GrepRefused):
            compile_query(pattern, mode, False)


PLAN = "Plan.pdf"


def _plan(document_id: str, folder: str) -> FileRow:
    return FileRow(file_name=PLAN, shelf="project", collection=COLLECTION, folder=folder, document_id=document_id)


def _plan_chunk(document_id: str, text: str):
    chunk = _chunks()[0]
    metadata = {**chunk.metadata, "document_id": document_id}
    return chunk.model_copy(update={"chunk_id": document_id, "file_name": PLAN, "content": text, "metadata": metadata})


class _FilteringRetriever(Retriever):
    async def find_text(self, collection, pattern, *, filters=None, **options):
        left_out = [
            document_id
            for clause in (filters or {}).get("$and", [])
            for document_id in clause.get("document_id", {}).get("$nin", [])
        ]
        found = await super().find_text(collection, pattern, **options)
        return [chunk for chunk in found if chunk.metadata.get("document_id") not in left_out]


def _two_plans() -> tuple[_FilteringRetriever, list[FileRow]]:
    found = [_plan_chunk("doc-eg", "Tür T30 im EG"), _plan_chunk("doc-og", "Tür T30, Tür T30 im OG")]
    return _FilteringRetriever({COLLECTION: found}), [_plan("doc-eg", "EG"), _plan("doc-og", "OG")]


class TestTwoDocumentsOfOneName:
    async def test_each_match_stands_under_its_own_path(self) -> None:
        retriever, rows = _two_plans()
        text = (await _backend(retriever, rows=rows).grep("T30", output_mode="count")).text
        assert "/project/EG/Plan.pdf.md: 1" in text
        assert "/project/OG/Plan.pdf.md: 2" in text

    async def test_a_folder_leaves_out_the_namesake_filed_elsewhere(self) -> None:
        retriever, rows = _two_plans()
        text = (await _backend(retriever, rows=rows).grep("T30", path="/project/EG", output_mode="count")).text
        assert "/project/EG/Plan.pdf.md: 1" in text
        assert "/project/OG" not in text

    async def test_the_stored_pages_are_read_for_the_document_that_matched(self) -> None:
        asked: list[str | None] = []

        async def reader(collection, file_name, *, wanted=None, document_id=None, version=None):
            asked.append(document_id)

        retriever, rows = _two_plans()
        backend = _backend(retriever, rows=rows)
        backend._stored_reader = reader
        await backend.grep("T30")
        assert sorted(asked) == ["doc-eg", "doc-og"]


class TestThePathOfOneDocument:
    @pytest.mark.parametrize("path", ["/project/OG/Plan.pdf.md", "/project/OG/Plan.pdf"])
    async def test_it_limits_the_search_to_that_document(self, path) -> None:
        retriever, rows = _two_plans()
        result = await _backend(retriever, rows=rows).grep("T30", path=path, output_mode="count")
        assert "/project/OG/Plan.pdf.md: 2" in result.text
        assert "/project/EG" not in result.text

    async def test_a_path_that_names_nothing_is_still_no_folder(self) -> None:
        result = await _backend(Retriever({})).grep("T30", path="/project/Fehlt.pdf")
        assert result.text.startswith('No folder "/project/Fehlt.pdf')

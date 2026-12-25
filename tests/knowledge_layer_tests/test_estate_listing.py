from __future__ import annotations

import pytest
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import glob_files
from knowledge_layer_testing.estate_listing import ROWS
from knowledge_layer_testing.estate_listing import _backend
from knowledge_layer_testing.estate_listing import _no_in_flight  # noqa: F401 - autouse fixture


class TestLs:
    async def test_the_root_lists_the_places_with_their_counts(self) -> None:
        result = await _backend().ls("/", drafts=True)
        lines = result.text.split("\n")
        assert lines[1].startswith("/project/") and "4 documents" in lines[1]
        assert any(line.startswith("/office/") for line in lines)
        assert any(line.startswith("/law/oib/") for line in lines)
        assert any(line.startswith("/drafts/") for line in lines)
        assert not any(line.startswith("/chat/") for line in lines), "a place with nothing readable is not listed"

    async def test_a_folder_lists_its_subfolders_and_its_files(self) -> None:
        result = await _backend().ls("/project/Einreichung/")
        assert result.status == "ok"
        assert "Pläne/" in result.text and "2 documents" in result.text
        assert "Baubeschreibung.docx.md" in result.text and "ersetzt durch Baubeschreibung_v2.docx" in result.text
        assert "README.md" in result.text
        assert "Citation:" not in result.text

    async def test_a_file_row_carries_pages_dokumentart_and_plankopf(self) -> None:
        result = await _backend().ls("/project/Einreichung/Plaene")
        row = next(line for line in result.text.split("\n") if line.startswith("EP-01"))
        assert "4 pp" in row and "submission_plan" in row and "Plankopf" in row

    async def test_a_restricted_folder_reads_like_one_that_does_not_exist(self) -> None:
        restricted = await _backend().ls("/project/Personal/")
        absent = await _backend().ls("/project/Persona/")
        assert restricted.status == absent.status == "error"
        assert restricted.text.replace("Personal", "X") == absent.text.replace("Persona", "X")
        listing = await _backend().ls("/project/")
        assert "Personal" not in listing.text and "Vertrag" not in listing.text

    async def test_depth_draws_the_tree_as_folder_cards(self) -> None:
        result = await _backend().ls("/project/", depth=3)
        assert "folder cards" in result.text and "Einreichung/Pläne/" in result.text

    async def test_the_law_is_flat(self) -> None:
        result = await _backend().ls("/law/oib/")
        assert "oib-rl_2_ausgabe_mai_2023.pdf.md" in result.text

    async def test_a_path_that_is_not_canonical_is_refused(self) -> None:
        result = await _backend().ls("/project/../office/")
        assert result.status == "error"


class TestGlob:
    async def test_a_name_pattern_at_any_depth_folded(self) -> None:
        result = await _backend().glob("*brandschutz*")
        assert "/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md" in result.text
        assert "1 file match" in result.text

    async def test_the_pdf_extension_finds_the_served_text(self) -> None:
        files = await _backend().listable_files()
        assert {file.row.file_name for file in glob_files(files, "*.pdf", "/project/")} == {
            "EP-01_Grundrisse.pdf",
            "EP-02_Schnitte.pdf",
            "Brandschutzkonzept.pdf",
        }

    async def test_a_relative_and_an_absolute_path_pattern(self) -> None:
        files = await _backend().listable_files()
        assert [f.row.file_name for f in glob_files(files, "Einreichung/**/EP-0?_*", "/project/")] == [
            "EP-01_Grundrisse.pdf",
            "EP-02_Schnitte.pdf",
        ]
        assert [f.row.file_name for f in glob_files(files, "/office/**/*.{docx,xlsx}")] == ["Vorlage.docx"]
        assert [f.row.file_name for f in glob_files(files, "Plaene/*", "/project/Einreichung/")] == [
            "EP-01_Grundrisse.pdf",
            "EP-02_Schnitte.pdf",
        ]

    async def test_a_restricted_name_is_no_match(self) -> None:
        found = await _backend().glob("Vertrag*")
        nothing = await _backend().glob("Vertrxg*")
        assert found.text.replace("Vertrag", "X") == nothing.text.replace("Vertrxg", "X")


class TestTheFolderCard:
    async def test_readme_is_the_folders_card_and_no_source(self) -> None:
        result = await _backend().read_file("/project/Einreichung/README.md")
        assert result.status == "ok" and result.hits == ()
        assert "folder card" in result.text and "3 documents" in result.text
        assert "Citation:" not in result.text

    async def test_a_real_readme_keeps_its_name(self) -> None:
        real = FileRow(file_name="README.md", shelf="project", collection="proj_a", folder="Einreichung")

        async def pages(collection, file_name, *, wanted=None, document_id=None, opening=None):
            from knowledge_layer import stored_pages

            return stored_pages.PageText(
                pages=[stored_pages.Page(number=1, text="Lies mich")], origin="chunks", page_count=1
            )

        backend = _backend([*ROWS, real])
        backend._page_reader = pages
        result = await backend.read_file("/project/Einreichung/README.md")
        assert 'document "README.md"' in result.text
        listing = await backend.ls("/project/Einreichung/")
        assert "the folder card" not in listing.text

    async def test_no_card_for_a_restricted_folder(self) -> None:
        result = await _backend().read_file("/project/Personal/README.md")
        assert result.status == "error" and result.text.startswith('No file "/project/Personal/README.md".')


async def test_a_glob_limited_to_one_document_finds_that_document() -> None:
    listing = await _backend().glob("*", "/project/Einreichung/Pläne/EP-01_Grundrisse.pdf")
    assert "EP-01_Grundrisse.pdf" in listing.text
    assert "EP-02_Schnitte.pdf" not in listing.text


@pytest.mark.parametrize("path", ["/project/Plan", "/project/Plan/"])
async def test_a_glob_counts_only_the_files_of_the_folder_it_looked_in(path) -> None:
    rows = [
        FileRow(file_name="A.pdf", shelf="project", collection="proj_a", folder="Plan"),
        FileRow(file_name="B.pdf", shelf="project", collection="proj_a", folder="Planung"),
        FileRow(file_name="C.pdf", shelf="project", collection="proj_a", folder="Planung"),
    ]
    listing = await _backend(rows).glob("*.docx", path)
    assert "(1 file searched)" in listing.text


async def test_a_glob_below_law_finds_no_file_of_the_project() -> None:
    listing = await _backend().glob("*", "/law")
    assert "oib-rl_2_ausgabe_mai_2023.pdf.md" in listing.text and "(1 searched)" in listing.text
    assert "/project/" not in listing.text


async def test_the_subfolders_of_a_folder_spelled_two_ways_are_all_listed() -> None:
    rows = [
        FileRow(file_name="A.pdf", shelf="project", collection="proj_a", folder="Pläne/Grundrisse"),
        FileRow(file_name="B.pdf", shelf="project", collection="proj_a", folder="Plaene/Details"),
    ]
    listing = await _backend(rows).ls("/project/Pläne")
    assert "Grundrisse/" in listing.text and "Details/" in listing.text

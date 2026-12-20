from __future__ import annotations

from dataclasses import dataclass

from agent.common.document_names import documents_named
from agent.common.document_names import name_key


@dataclass(frozen=True)
class _Row:
    file_name: str
    document_id: str | None = None
    folder: str = ""

    @property
    def paths(self) -> frozenset[str]:
        return frozenset({name_key(f"{self.folder}/{self.file_name}".strip("/"))})


PLAN = _Row("Grundriss EG.pdf", "doc-1", "Einreichung")
PLAN_OLD = _Row("Grundriss EG.pdf", "doc-2", "Archiv")
LIST = _Row("Raumliste.xlsx", "doc-3")
ROWS = [PLAN, PLAN_OLD, LIST]


def test_an_id_names_one_document_even_where_names_repeat() -> None:
    assert documents_named("doc-2", ROWS) == [PLAN_OLD]


def test_a_folder_path_picks_one_of_two_files_of_one_name() -> None:
    assert documents_named("/Einreichung/Grundriss EG.pdf", ROWS) == [PLAN]


def test_one_name_in_two_folders_comes_back_ambiguous_never_picked() -> None:
    assert documents_named("grundriss eg.pdf", ROWS) == [PLAN, PLAN_OLD]


def test_the_name_without_its_suffix_and_a_part_of_it_resolve_in_that_order() -> None:
    assert documents_named("Raumliste", ROWS) == [LIST]
    assert documents_named("liste", ROWS) == [LIST]


def test_unicode_forms_and_case_compare_equal() -> None:
    assert name_key("Fla\u0308che.pdf") == name_key("FLÄCHE.pdf")
    assert documents_named("RAUMLISTE.XLSX", ROWS) == [LIST]

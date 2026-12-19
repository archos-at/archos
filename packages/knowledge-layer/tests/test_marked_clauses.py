from __future__ import annotations

from functools import partial
from types import SimpleNamespace

import pytest
from knowledge_layer.read_passage.marked_clauses import marked_clauses
from knowledge_layer_testing.family_corpus import clause_chunk
from knowledge_layer_testing.family_corpus import family_search
from knowledge_layer_testing.family_corpus import install_corpus
from knowledge_layer_testing.family_corpus import marked_chunk

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.knowledge.schema import ContentType

CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
HEAD = "OIB-Richtlinie 2 — Brandschutz\n3 Ausbreitung von Feuer und Rauch innerhalb des Bauwerkes › 3.5 Fassaden\n\n"
PV = "Photovoltaikanlagen auf Dächern der Gebäudeklassen 3 bis 5"


def _unchanged(clause: str):
    chunk = clause_chunk(CHANGES, clause, clause.count(".") + 1, "", 7, content=f"{clause} Text wie 2019")
    chunk.metadata.update(change_marks=[], changes_against="Ausgabe April 2019")
    return chunk


def _table():
    chunk = clause_chunk(CHANGES, "Tabelle 2b", 1, "", 28)
    chunk.content_type = ContentType.TABLE
    return chunk


def _change_list():
    return [
        marked_chunk(CHANGES, "0", 4, "0 Vorbemerkungen\nBestimmungen eingehalten werden[+, wobei Wechselwirkungen+]."),
        _unchanged("3.5.11"),
        marked_chunk(CHANGES, "3.4.5", 6, "3.4.5 Stockwerksverteiler, [~Messeinrichtungen~] [+sowie Wechselrichter+]"),
        marked_chunk(CHANGES, "3.5.12", 8, f"{HEAD}[+3.5.12 Für Fassadenbegrünungen gilt:\na) Materialien.+]"),
        marked_chunk(CHANGES, "3.13", 11, f"OIB-Richtlinie 2 — Brandschutz\n\n[+3.13 {PV}+]"),
        marked_chunk(CHANGES, "3.13.1", 11, f"OIB-Richtlinie 2 — Brandschutz\n› 3.13 {PV}\n\n[+3.13.1 Für PV gilt:+]"),
        marked_chunk(CHANGES, "3.13.2", 12, "[+3.13.2 Der Einbrand ist einzuschränken.+]"),
        marked_chunk(CHANGES, "7.1.8", 15, "[~7.1.8~] Wirtschaftsgebäude müssen entfernt sein."),
        marked_chunk(CHANGES, "7.3.3", 16, "7.3.3 Decken sind als Trenndecken [~auszuführen.~][+ +]"),
        marked_chunk(CHANGES, "11", 23, "11 Sondergebäude\nb) Versammlungsstätten\n[+− mit mehr als 4.800 m²,+]"),
        _table(),
    ]


class TestTheChangeListSaysWhatIsNew:
    def test_a_clause_whose_number_is_marked_is_new_and_takes_its_sub_clauses_with_it(self):
        found = marked_clauses(_change_list(), "doc-2", "Änderungen zu OIB-Richtlinie 2")

        assert found.new == ("3.5.12", "3.13")
        assert dict(found.within_new) == {"3.5.12": 0, "3.13": 2}

    def test_new_clauses_are_named_in_clause_order_not_in_the_order_read(self):
        read = [
            marked_chunk(CHANGES, number, 9, f"[+{number} Neu.+]")
            for number in ("3.8.1", "3.9.8", "3.9.9", "3.9.7", "3.11")
        ]
        read.insert(0, marked_chunk(CHANGES, "3.10", 9, "3.10 Text [~geändert~]"))

        found = marked_clauses(read, "doc-2", "Änderungen zu OIB-Richtlinie 2.1")

        assert found.new == ("3.8.1", "3.9.7", "3.9.8", "3.9.9", "3.11")
        assert found.editorial == ("3.10",)

    def test_a_clause_with_a_content_mark_in_its_text_is_changed_and_one_with_only_editorial_marks_apart(self):
        found = marked_clauses(_change_list(), "doc-2", "Änderungen zu OIB-Richtlinie 2")

        assert found.changed == ("0", "3.4.5", "11")
        assert found.editorial == ("7.1.8", "7.3.3")

    def test_the_passages_not_read_for_marks_are_counted_and_the_edition_is_the_stored_one(self):
        found = marked_clauses(_change_list(), "doc-2", "Änderungen zu OIB-Richtlinie 2")

        assert found.unread == 1
        assert found.against == "Ausgabe April 2019"

    def test_a_drawing_of_the_change_list_is_not_counted_as_not_read_for_marks(self):
        drawing = clause_chunk(CHANGES, "", 1, "", 18, content="[DRAWING from page 18]\n\naxonometric view")
        drawing.content_type = ContentType.DRAWING

        found = marked_clauses([*_change_list(), drawing], "doc-2", "Änderungen zu OIB-Richtlinie 2")

        assert found.unread == 1

    def test_a_change_list_read_before_marks_were_kept_says_nothing(self):
        plain = [clause_chunk(CHANGES, "3.13", 2, PV, 11)]

        assert marked_clauses(plain, "doc-2", "Änderungen zu OIB-Richtlinie 2") is None


NEW_FILE = "oib-rl_2_ausgabe_mai_2023.pdf"
OLD_FILE = "oib-rl_2_ausgabe_april_2019.pdf"
STORED = {
    NEW_FILE: ("oib_guideline", "OIB-Richtlinie 2, Ausgabe Mai 2023"),
    OLD_FILE: ("oib_guideline", "OIB-Richtlinie 2, Ausgabe April 2019"),
}
CHANGE_ROW = SimpleNamespace(
    file_name=CHANGES,
    display_title="Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023",
    doc_class="oib_amendment",
    document_id="doc-2",
)


@pytest.fixture(autouse=True)
def _capturing():
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)


@pytest.fixture
def corpus(monkeypatch):
    return partial(install_corpus, monkeypatch)


def _outline(file_name: str, *subs: tuple[str, str]):
    top = [clause_chunk(file_name, clause, 1, title, 4) for clause, title in (("0", "Vorbemerkungen"), ("3", "Feuer"))]
    return [*top, *(clause_chunk(file_name, clause, 2, title, 5) for clause, title in subs)]


async def _overview(corpus, change_list) -> str:
    store = corpus({"2": NEW_FILE, "2 (2019)": OLD_FILE}, stored=STORED, companions=(CHANGE_ROW,))
    store.outlines[NEW_FILE] = _outline(NEW_FILE, ("3.12", "Rauchableitung"), ("3.13", PV))
    store.outlines[OLD_FILE] = _outline(OLD_FILE, ("3.12", "Rauchableitung"))
    store.documents = {CHANGES: change_list}
    out = await family_search("OIB 2")
    (line,) = [line for line in out.split("\n") if line.startswith("Other edition")]
    return line


class TestTheOverviewNamesWhatTheChangeListMarks:
    async def test_every_new_clause_at_any_depth_is_named_with_the_call_for_the_whole_list(self, corpus):
        line = await _overview(corpus, _change_list())

        assert (
            'Its change list "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023" marks against Ausgabe April 2019, '
            f'at every depth: new Punkte 3.5.12 and 3.13 "{PV}" with 2 sub-Punkte; '
            "changed in content Punkte 0, 3.4.5 and 11; only editorially 2 more; "
            "1 of its passages is not read for marks. "
            'Every marked change: call-operation {"name":"passage-read","input":{"document":"doc-2","changes":true}}.'
        ) in line
        assert "Among the sub-Punkte" not in line

    async def test_a_change_list_without_marks_leaves_the_outline_comparison(self, corpus):
        line = await _overview(corpus, [clause_chunk(CHANGES, "3.13", 2, PV, 11)])

        assert f'Among the sub-Punkte, new in Ausgabe Mai 2023: 3.13 "{PV}"' in line
        assert "Its change list" not in line

    async def test_the_change_list_of_another_edition_leaves_the_outline_comparison(self, corpus):
        older = SimpleNamespace(
            **{**vars(CHANGE_ROW), "display_title": "Änderungen zu OIB-Richtlinie 2, Ausgabe April 2019"}
        )
        store = corpus({"2": NEW_FILE, "2 (2019)": OLD_FILE}, stored=STORED, companions=(older,))
        store.outlines[NEW_FILE] = _outline(NEW_FILE, ("3.12", "Rauchableitung"), ("3.13", PV))
        store.outlines[OLD_FILE] = _outline(OLD_FILE, ("3.12", "Rauchableitung"))
        store.documents = {CHANGES: _change_list()}

        out = await family_search("OIB 2")

        assert f'Among the sub-Punkte, new in Ausgabe Mai 2023: 3.13 "{PV}"' in out
        assert "Its change list" not in out

    async def test_a_legend_that_names_no_edition_compared_against_leaves_the_outline_comparison(self, corpus):
        unnamed = _change_list()
        for chunk in unnamed:
            chunk.metadata.pop("changes_against", None)

        line = await _overview(corpus, unnamed)

        assert f'Among the sub-Punkte, new in Ausgabe Mai 2023: 3.13 "{PV}"' in line
        assert "Its change list" not in line

    async def test_a_change_list_read_only_up_to_the_cap_says_so_and_keeps_the_outline(self, corpus, monkeypatch):
        from knowledge_layer.read_passage import marked_clauses as module

        monkeypatch.setattr(module, "MAX_CHANGE_CHUNKS", len(_change_list()))

        line = await _overview(corpus, _change_list())

        assert f"marks against Ausgabe April 2019, in the first {len(_change_list())} of its passages" in line
        assert f'Among the sub-Punkte, new in Ausgabe Mai 2023: 3.13 "{PV}"' in line

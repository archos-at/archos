from __future__ import annotations

from functools import partial
from types import SimpleNamespace

import pytest
from knowledge_layer.read_passage.family import FamilyMember
from knowledge_layer.read_passage.family_lines import SAME_PLACES
from knowledge_layer.read_passage.family_lines import companions_of
from knowledge_layer.read_passage.family_lines import family_trailer
from knowledge_layer.read_passage.outline import OutlineEntry
from knowledge_layer_testing.family_corpus import MEMBERS
from knowledge_layer_testing.family_corpus import citations
from knowledge_layer_testing.family_corpus import clause_chunk
from knowledge_layer_testing.family_corpus import family_search
from knowledge_layer_testing.family_corpus import install_corpus

from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.knowledge_context import door_editions

NEW = "OIB-Richtlinie 2, Ausgabe Mai 2023"
OLD = "OIB-Richtlinie 2, Ausgabe April 2019"


@pytest.fixture(autouse=True)
def _capturing():
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)


@pytest.fixture
def corpus(monkeypatch):
    return partial(install_corpus, monkeypatch)


def _entries(*titles: tuple[str, str]) -> tuple[OutlineEntry, ...]:
    return tuple(OutlineEntry(clause, title, "3", 1) for clause, title in titles)


def _member(number: str, title: str, file_name: str, entries, zero: str = "", pages: int | None = None):
    chunks = (clause_chunk(file_name, "0", 1, "Vorbemerkungen", 2, content=zero),) if zero else ()
    return FamilyMember(
        number, title, chunks, entries, file_name=file_name, document_id=f"id-{file_name}", page_count=pages
    )


SAME = _entries(("1", "Begriffsbestimmungen"), ("2", "Allgemeine Anforderungen"))


def _lines(shown, others, companions=(), parts=()) -> list[str]:
    return family_trailer("OIB-Richtlinie 2", shown, others, companions, parts).split("\n")


class TestTheOtherEditionIsOneLine:
    def test_alike_editions_say_so_in_one_line(self):
        new = _member("2", NEW, "new.pdf", SAME, zero="Gilt für alle.", pages=36)
        old = _member("2", OLD, "old.pdf", SAME, zero="Gilt für alle.", pages=40)

        (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]

        assert line == (
            'Other edition: document id-old.pdf "OIB-Richtlinie 2, Ausgabe April 2019". Against it, '
            "Ausgabe Mai 2023 has the same 2 Punkte under the same titles; Punkt 0 in the same words; "
            "36 pages against 40."
        )

    def test_a_new_a_lost_and_a_moved_heading_are_named_by_their_clause(self):
        new = _member("2", NEW, "new.pdf", _entries(("1", "Begriffe"), ("2", "Fluchtwege"), ("3", "Rauchabzug")))
        old = _member("2", OLD, "old.pdf", _entries(("1", "Begriffe"), ("3", "Fluchtwege"), ("4", "Löschwasser")))

        (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]

        assert "Punkt 3 under titles it lacks" in line
        assert "no Punkt titled as its Punkt 4" in line
        assert "its Punkt 3 as 2" in line

    def test_a_scope_in_other_words_is_said(self):
        new = _member("2", NEW, "new.pdf", SAME, zero="Gilt für Gebäude.")
        old = _member("2", OLD, "old.pdf", SAME, zero="Gilt für Bauwerke.")

        assert "Punkt 0 in other words" in "\n".join(_lines([new], [old]))

    def test_the_places_of_a_second_other_edition_alike_the_first_are_not_repeated(self):
        bound = tuple(
            EditionBindings(
                edition_id=f"edition:{name}",
                label="Ausgabe April 2019",
                bindings=(EditionBinding("South", "work:bto", "Building Technical Ordinance", designation="BTO"),),
                corpus_files=(name,),
            )
            for name in ("old.pdf", "old-1.pdf")
        )
        shown = [_member("2", NEW, "new.pdf", SAME), _member("2.1", NEW.replace(" 2,", " 2.1,"), "new-1.pdf", SAME)]
        others = [_member("2", OLD, "old.pdf", SAME), _member("2.1", OLD.replace(" 2,", " 2.1,"), "old-1.pdf", SAME)]

        with door_editions(bound):
            first, second = [line for line in _lines(shown, others) if line.startswith("Other edition")]

        assert "binding in South through BTO" in first
        assert f", {SAME_PLACES}." in second


def _row(file_name: str, title: str, doc_class: str) -> SimpleNamespace:
    return SimpleNamespace(file_name=file_name, display_title=title, doc_class=doc_class, document_id=f"id-{file_name}")


COMPANIONS = (
    _row("erl-2-2019.pdf", "Erläuterungen zu OIB-Richtlinie 2, Ausgabe April 2019", "oib_explanatory_note"),
    _row("erl-2-2023.pdf", "Erläuterungen zu OIB-Richtlinie 2, Ausgabe Mai 2023", "oib_explanatory_note"),
    _row("ae-2-2023.pdf", "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023", "oib_amendment"),
    _row("ae-lf-2-2023.pdf", "Änderungen zu OIB-Leitfaden zur OIB-Richtlinie 2, Ausgabe Mai 2023", "oib_amendment"),
    _row("lf-2-2019.pdf", "Leitfaden zur OIB-Richtlinie 2, Ausgabe April 2019", "oib_guide"),
    _row("erl-3-2023.pdf", "Erläuterungen zu OIB-Richtlinie 3, Ausgabe Mai 2023", "oib_explanatory_note"),
    _row("erl-2-1-2023.pdf", "Erläuterungen zu OIB-Richtlinie 2.1, Ausgabe Mai 2023", "oib_explanatory_note"),
)


class TestTheCompanionsAreReadWithIt:
    SHOWN = (_member("2", NEW, "new.pdf", SAME),)

    def test_each_kind_comes_once_in_the_shown_edition_where_there_is_one(self):
        chosen = companions_of(COMPANIONS, "OIB-Richtlinie 2", self.SHOWN)

        assert [item.file_name for item in chosen] == [
            "erl-2-2023.pdf",
            "ae-2-2023.pdf",
            "lf-2-2019.pdf",
            "ae-lf-2-2023.pdf",
        ]

    def test_they_stand_under_their_part_and_another_edition_is_named(self):
        lines = _lines(self.SHOWN, (), companions_of(COMPANIONS, "OIB-Richtlinie 2", self.SHOWN))

        assert lines[-2] == "Read with it, the same edition unless named:"
        assert lines[-1] == (
            "2: Erläuterungen document id-erl-2-2023.pdf; Änderungen document id-ae-2-2023.pdf; "
            'Leitfaden document id-lf-2-2019.pdf "Leitfaden zur OIB-Richtlinie 2, Ausgabe April 2019"; '
            "Änderungen to the Leitfaden document id-ae-lf-2-2023.pdf"
        )

    def test_a_part_not_shown_brings_no_companion(self):
        chosen = companions_of(COMPANIONS, "OIB-Richtlinie 2", self.SHOWN)

        assert not {"erl-2-1-2023.pdf", "erl-3-2023.pdf"} & {item.file_name for item in chosen}


class TestOneNamedPartIsTheWholeAnswer:
    async def test_the_part_alone_is_the_hit_and_the_others_are_one_call_away(self, corpus):
        corpus(MEMBERS)

        out = await family_search("OIB 2.2")

        assert citations(out) == [f"{MEMBERS['2.2']}, p.2"]
        assert out.count("\nContents of ") == 1
        assert "\nThe other parts of OIB-Richtlinie 2: 2, 2.1, 2.3. All of them: " in out

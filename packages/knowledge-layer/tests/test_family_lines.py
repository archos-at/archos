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


def _subs(*titles: tuple[str, str]) -> tuple[OutlineEntry, ...]:
    return tuple(OutlineEntry(clause, title, "3", 2, headed=bool(title)) for clause, title in titles)


def _member(number: str, title: str, file_name: str, entries, zero: str = "", pages: int | None = None, subs=()):
    chunks = (clause_chunk(file_name, "0", 1, "Vorbemerkungen", 2, content=zero),) if zero else ()
    return FamilyMember(
        number,
        title,
        chunks,
        entries,
        file_name=file_name,
        document_id=f"id-{file_name}",
        page_count=pages,
        subentries=tuple(subs),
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
            'Other edition: document id-old.pdf "OIB-Richtlinie 2, Ausgabe April 2019". Against it: '
            "The same 2 Punkte under the same titles. Punkt 0 in the same words. 36 pages against 40."
        )

    def test_a_new_a_lost_and_a_moved_heading_are_said_in_plain_words_with_their_titles(self):
        new = _member("2", NEW, "new.pdf", _entries(("1", "Begriffe"), ("2", "Fluchtwege"), ("3", "Rauchabzug")))
        old = _member("2", OLD, "old.pdf", _entries(("1", "Begriffe"), ("3", "Fluchtwege"), ("4", "Löschwasser")))

        (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]

        assert line.endswith(
            'Against it: New in Ausgabe Mai 2023: Punkt 3 "Rauchabzug". '
            'Ausgabe April 2019\'s Punkt 4 "Löschwasser" is gone or renamed. '
            "Its Punkt 3 is now 2."
        )

    def test_a_long_title_is_cut_at_a_word(self):
        title = "Zusätzliche Anforderungen an Garagen und Parkdecks für wasserstoffbetriebene Kraftfahrzeuge"
        new = _member("2", NEW, "new.pdf", _entries(("1", "Begriffe"), ("9", title)))
        old = _member("2", OLD, "old.pdf", _entries(("1", "Begriffe")))

        (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]

        assert 'Punkt 9 "Zusätzliche Anforderungen an Garagen und Parkdecks für wasserstoffbetriebene …"' in line

    def test_titles_that_open_alike_name_only_where_they_differ(self):
        opening = "Zusätzliche Anforderungen an Garagen und Parkdecks für"
        new = _member("2", NEW, "new.pdf", _entries(("8", f"{opening} Flüssiggas"), ("9", f"{opening} Wasserstoff")))
        old = _member("2", OLD, "old.pdf", _entries(("8", f"{opening} Flüssiggas und Wasserstoff")))

        (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]

        assert f'New in Ausgabe Mai 2023: Punkt 8 "{opening} Flüssiggas" and Punkt 9 "… Wasserstoff".' in line
        assert 'Ausgabe April 2019\'s Punkt 8 "… Flüssiggas und Wasserstoff" is gone or renamed.' in line

    def test_a_scope_in_other_words_says_which_words(self):
        new = _member("2", NEW, "new.pdf", SAME, zero="Gilt für Gebäude.")
        old = _member("2", OLD, "old.pdf", SAME, zero="Gilt für Bauwerke.")

        assert 'Punkt 0 says "Gebäude" where Ausgabe April 2019 says "Bauwerke"' in "\n".join(_lines([new], [old]))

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
        assert f", {SAME_PLACES.format(edition=chr(34) + OLD + chr(34))}. Against it" in second


def _against(new, old) -> str:
    (line,) = [line for line in _lines([new], [old]) if line.startswith("Other edition")]
    return line.split(" Against it: ", 1)[1]


CLAUSES = _entries(("1", "Begriffsbestimmungen"), ("3", "Ausbreitung von Feuer"))
PV = "Photovoltaikanlagen auf Dächern der Gebäudeklassen 3 bis 5"


class TestTheOtherEditionReachesTheSubClauses:
    def test_a_new_sub_clause_under_the_same_clauses_is_named_with_its_title(self):
        new = _member("2", NEW, "new.pdf", CLAUSES, subs=_subs(("3.12", "Rauchableitung"), ("3.13", PV)))
        old = _member("2", OLD, "old.pdf", CLAUSES, subs=_subs(("3.12", "Rauchableitung")))

        assert _against(new, old) == (
            f'The same 2 Punkte under the same titles. Among the sub-Punkte, new in Ausgabe Mai 2023: 3.13 "{PV}".'
        )

    def test_a_renamed_a_moved_and_a_new_sub_clause_without_heading_are_each_said(self):
        new = _member(
            "2",
            NEW,
            "new.pdf",
            CLAUSES,
            subs=_subs(
                ("3.1", "Wandbekleidungen und Deckenbekleidungen"),
                ("3.2", "Photovoltaik"),
                ("3.3", "Sonstige"),
                ("3.4", ""),
            ),
        )
        old = _member(
            "2", OLD, "old.pdf", CLAUSES, subs=_subs(("3.1", "Wandbekleidungen und Rohdecken"), ("3.2", "Sonstige"))
        )

        assert _against(new, old) == (
            "The same 2 Punkte under the same titles. "
            'Among the sub-Punkte, new in Ausgabe Mai 2023: 3.2 "Photovoltaik" and 3.4, without a heading. '
            '3.1 "Wandbekleidungen und Rohdecken" is now "Wandbekleidungen und Deckenbekleidungen". '
            '3.2 "Sonstige" is now 3.3.'
        )

    def test_sub_clauses_under_a_new_clause_are_left_to_that_clause(self):
        new = _member(
            "2", NEW, "new.pdf", (*CLAUSES, *_entries(("4", "Ladestationen"))), subs=_subs(("4.1", "Garagen"))
        )
        old = _member("2", OLD, "old.pdf", CLAUSES, subs=_subs(("3.1", "Brandabschnitte")))

        assert "Among the sub-Punkte" not in _against(new, old)

    def test_alike_sub_clauses_are_counted_in_the_same_line(self):
        subs = _subs(("3.1", "Brandabschnitte"), ("3.2", "Trennwände"))
        new = _member("2", NEW, "new.pdf", CLAUSES, subs=subs)
        old = _member("2", OLD, "old.pdf", CLAUSES, subs=subs)

        assert _against(new, old) == "The same 2 Punkte and 2 sub-Punkte under the same titles."


MIXED = (
    "Für Gebäude mit gemischter Nutzung gelten die Anforderungen als erfüllt, wenn die Bestimmungen eingehalten werden"
)


class TestClauseZeroSaysWhatDiffers:
    def test_an_added_half_sentence_is_quoted(self):
        new = _member(
            "2", NEW, "new.pdf", SAME, zero=f"{MIXED}, wobei Wechselwirkungen zu berücksichtigen sind.\nVon …"
        )
        old = _member("2", OLD, "old.pdf", SAME, zero=f"{MIXED}.\nVon …")

        assert _against(new, old) == (
            'The same 2 Punkte under the same titles. Punkt 0 adds "wobei Wechselwirkungen zu berücksichtigen sind".'
        )

    def test_a_line_break_hyphen_is_no_difference(self):
        new = _member("2", NEW, "new.pdf", SAME, zero="Öffnungen müssen selbstschließende Ab-\nschlüsse erhalten.")
        old = _member("2", OLD, "old.pdf", SAME, zero="Öffnungen müssen selbstschließende Abschlüsse erhalten, neu.")

        assert 'Punkt 0 drops "neu"' in _against(new, old)

    def test_a_long_addition_is_cut_after_a_few_words(self):
        opening = "Bei Garagen von anerkannten Einsatzorganisationen sind Ausnahmen in Bezug auf Lagerungen zulässig"
        added = f"{opening}, sofern nötig."
        new = _member("2", NEW, "new.pdf", SAME, zero=f"Gilt für Garagen. {added} Von …")
        old = _member("2", OLD, "old.pdf", SAME, zero="Gilt für Garagen. Von …")

        assert f'Punkt 0 adds "{opening} …"' in (_against(new, old))

    def test_a_text_changed_in_many_places_points_to_the_other_text(self):
        new = _member("2", NEW, "new.pdf", SAME, zero="Eins gilt. Zwei gilt. Drei gilt. Vier gilt.")
        old = _member("2", OLD, "old.pdf", SAME, zero="Eins galt. Zwei galt. Drei galt. Vier galt.")

        assert _against(new, old) == (
            "The same 2 Punkte under the same titles. Punkt 0 in other words, its text there: "
            'call-operation {"name":"passage-read","input":{"document":"id-old.pdf","clause":"0"}}.'
        )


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

        assert lines[-2] == "Read with it:"
        assert lines[-1] == (
            '2: document id-erl-2-2023.pdf "Erläuterungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"; '
            'document id-ae-2-2023.pdf "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"; '
            'document id-lf-2-2019.pdf "Leitfaden zur OIB-Richtlinie 2, Ausgabe April 2019"; '
            'document id-ae-lf-2-2023.pdf "Änderungen zu OIB-Leitfaden zur OIB-Richtlinie 2, Ausgabe Mai 2023"'
        )

    def test_a_part_not_shown_brings_no_companion(self):
        chosen = companions_of(COMPANIONS, "OIB-Richtlinie 2", self.SHOWN)

        assert not {"erl-2-1-2023.pdf", "erl-3-2023.pdf"} & {item.file_name for item in chosen}


PART_ROWS = (
    *COMPANIONS,
    _row("erl-2-2-2023.pdf", "Erläuterungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023", "oib_explanatory_note"),
    _row("ae-2-2-2023.pdf", "Änderungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023", "oib_amendment"),
)
CITING = "Hierbei ist der OIB-Leitfaden „Abweichungen im Brandschutz und Brandschutzkonzepte“ anzuwenden."


class TestANarrowedPartKeepsItsOwnCompanions:
    def _part(self, zero: str):
        return (_member("2.2", NEW.replace(" 2,", " 2.2,"), "new-2.pdf", SAME, zero=zero),)

    def test_its_own_come_and_the_family_guide_only_when_its_scope_names_it(self):
        shown = self._part(f"Gilt für Garagen. {CITING}")

        lines = _lines(shown, (), companions_of(PART_ROWS, "OIB-Richtlinie 2", shown))

        assert lines[-2:] == [
            '2: document id-lf-2-2019.pdf "Leitfaden zur OIB-Richtlinie 2, Ausgabe April 2019", which Punkt 0 '
            'of 2.2 names as "Abweichungen im Brandschutz und Brandschutzkonzepte"; '
            'document id-ae-lf-2-2023.pdf "Änderungen zu OIB-Leitfaden zur OIB-Richtlinie 2, Ausgabe Mai 2023"',
            '2.2: document id-erl-2-2-2023.pdf "Erläuterungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023"; '
            'document id-ae-2-2-2023.pdf "Änderungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023"',
        ]

    def test_a_scope_that_names_no_guide_brings_none(self):
        shown = self._part("Gilt für Garagen.")

        chosen = companions_of(PART_ROWS, "OIB-Richtlinie 2", shown)

        assert [item.file_name for item in chosen] == ["erl-2-2-2023.pdf", "ae-2-2-2023.pdf"]


class TestOneNamedPartIsTheWholeAnswer:
    async def test_the_part_alone_is_the_hit_and_the_others_are_one_call_away(self, corpus):
        corpus(MEMBERS)

        out = await family_search("OIB 2.2")

        assert citations(out) == [f"{MEMBERS['2.2']}, p.2"]
        assert out.count("\nContents of ") == 1
        assert "\nThe other parts of OIB-Richtlinie 2: 2, 2.1, 2.3. All of them: " in out

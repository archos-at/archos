from __future__ import annotations

import json
from pathlib import Path

import pytest

from agent.citations.entries import SourceEntry
from agent.citations.page_citations import Place
from agent.citations.page_citations import with_page_citations
from agent.citations.page_citations import written_citation
from agent.citations.passage_quote import QUOTE_CHARS
from agent.citations.passage_quote import words_behind
from agent.citations.registry import SourceRegistry

STORED = "5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c"
FIXTURES = Path(__file__).parents[1] / "fixtures"
WRITTEN = json.loads((FIXTURES / "page_citations.json").read_text(encoding="utf-8"))
BEHIND = json.loads((FIXTURES / "words_behind.json").read_text(encoding="utf-8"))
LAW_URL = "https://law.example.org/document?a=1&b=2"
STAIRS = (
    "3.1 Allgemeines\nTreppen sind sicher auszuführen. Die lichte Laufbreite muss\nmindestens 1,20 m betragen. "
    "Podeste sind frei zu halten."
)


def _guideline(**fields) -> SourceEntry:
    given = {
        "citation_key": "richtlinie_4.pdf, p.5",
        "title": "Richtlinie 4, Ausgabe 2023",
        "chunk_text": STAIRS,
        "clause": "3 Treppen › 3.1 Laufbreite",
        "shelf": "base",
        "document_id": "corpus-doc",
        "source_type": "knowledge_layer",
    }
    return SourceEntry(**{**given, **fields})


def _stored(**fields) -> SourceEntry:
    given = {"citation_key": "Konzept.pdf, p.2", "title": "Konzept.pdf", "shelf": "project", "document_id": STORED}
    return _guideline(**{**given, "clause": None, "chunk_text": "Die Fluchtweglänge beträgt 38 m.", **fields})


def _law(**fields) -> SourceEntry:
    given = {"citation_key": "Baugesetz § 88", "title": "Baugesetz", "clause": "§ 88", "public_url": LAW_URL}
    return _guideline(**{**given, "document_id": None, "chunk_text": "Bauwerke sind standsicher.", **fields})


@pytest.fixture
def registry() -> SourceRegistry:
    registry = SourceRegistry()
    assert [registry.add_passage(entry) for entry in (_guideline(), _stored(), _law())] == ["S1", "S2", "S3"]
    return registry


GUIDELINE_CITED = (
    ":cite[Richtlinie 4, Ausgabe 2023, Punkt 3.1, S. 5]"
    '{document="richtlinie_4.pdf" page="5" clause="3.1" quote="Die lichte Laufbreite muss mindestens 1,20 m betragen."}'
)
STORED_CITED = f':cite[Konzept, S. 2]{{document="{STORED}" page="2" quote="Die Fluchtweglänge beträgt 38 m."}}'
LAW_CITED = (
    ":cite[Baugesetz, § 88]"
    '{url="https://law.example.org/document?a=1&amp;b=2" clause="§ 88" quote="Bauwerke sind standsicher."}'
)


def _cited(text: str, registry: SourceRegistry, **options) -> str:
    return with_page_citations(text, registry, **{"german": True, **options}).text


def test_a_passage_id_becomes_the_source_itself_with_the_words_the_claim_rests_on(registry):
    assert (
        _cited("Die Laufbreite beträgt 1,20 m. [S1]", registry) == f"Die Laufbreite beträgt 1,20 m. {GUIDELINE_CITED}"
    )
    assert _cited("Der Fluchtweg misst 38 m[S2].", registry) == f"Der Fluchtweg misst 38 m{STORED_CITED}."
    assert _cited("Bauwerke stehen sicher [^S3]", registry) == f"Bauwerke stehen sicher {LAW_CITED}"


@pytest.mark.parametrize("ids", ["[S1] [S2] [S3]", "[S1, S2, S3]", "[S1–S3]", "[S1-S3]", "[S1; S2] [S3]"])
def test_every_id_of_a_group_is_a_source(registry, ids):
    text = _cited(f"Breite 1,20 m, 38 m, standsichere Bauwerke {ids}", registry)

    assert [text.count(cited) for cited in (GUIDELINE_CITED, STORED_CITED, LAW_CITED)] == [1, 1, 1]
    assert "[S" not in text


def test_an_id_the_turn_does_not_know_is_dropped(registry):
    assert _cited("Punkt 6 [S99]. Weiter.", registry) == "Punkt 6. Weiter."
    assert _cited("38 m [S2, S99].", registry) == f"38 m {STORED_CITED}."


@pytest.mark.parametrize("code", ["`[S1]`", "```\n[S1]\n```", "~~~\nRaum [S1]\n~~~"])
def test_code_keeps_what_only_looks_like_an_id(registry, code):
    assert _cited(f"{code}\n\n38 m [S2]", registry) == f"{code}\n\n38 m {STORED_CITED}"


def test_a_source_already_written_out_is_left_alone(registry):
    written = ':cite[Plan [S1]]{document="a.pdf" quote="Raum [S1]"}'
    assert _cited(f"38 m [S2] {written}", registry) == f"38 m {STORED_CITED} {written}"


def test_no_source_hides_behind_the_colon_before_it(registry):
    assert _cited("Fluchtweg 38 m:[S2]", registry) == f"Fluchtweg 38 m: {STORED_CITED}"


def test_the_place_the_writer_names_counts_inside_what_the_passage_covers(registry):
    long = registry.add_passage(_stored(page_end=4, chunk_text="Der Schacht ist belüftet."))

    assert 'page="3" clause="7.2"' in _cited(f"Der Schacht ist belüftet [{long}, S. 3, Punkt 7.2]", registry)
    assert 'page="2"' in _cited(f"Der Schacht ist belüftet [{long}, S. 9]", registry)


def test_an_english_page_names_the_place_in_english(registry):
    assert ":cite[Richtlinie 4, Ausgabe 2023, clause 3.1, p. 5]" in _cited(
        "At least 1,20 m [S1]", registry, german=False
    )


def test_a_source_nobody_can_open_is_named_in_words(registry):
    nowhere = registry.add_passage(_law(public_url=None, chunk_text="Ein Eintrag."))
    old_site = registry.add_passage(SourceEntry(url="http://example.org/a", title="Alte [Seite]", chunk_text="Text"))

    assert _cited(f"So ist es [{nowhere}].", registry) == "So ist es (Baugesetz, § 88)."
    assert _cited(f"So ist es [{old_site}].", registry) == r"So ist es ([Alte \[Seite\]](<http://example.org/a>))."


def test_signs_of_markdown_in_a_name_or_a_quote_do_not_break_the_page(registry):
    said = 'Das Maß "a|b" & `c` ist 14 cm'
    odd = registry.add_passage(_stored(title="Plan [A] *1:50* | Süd.pdf", chunk_text=said))

    assert _cited(f"| Maß 14 cm [{odd}] |", registry) == (
        rf"| Maß 14 cm :cite[Plan \[A\] \*1\:50\* \| Süd, S. 2]"
        f'{{document="{STORED}" page="2" quote="Das Maß &quot;a&#x7C;b&quot; &amp; &#x60;c&#x60; ist 14 cm"}} |'
    )


def test_licensed_and_private_words_are_not_copied_onto_a_page(registry):
    licensed = registry.add_passage(_stored(citation_key="Norm.pdf, p.7", chunk_text="Lizenzierter Wortlaut 7 m"))
    registry.keep_licensed_text("Norm.pdf, p.7", "Lizenzierter Wortlaut 7 m")
    private = registry.add_passage(_stored(shelf="personal", chunk_text="Privater Wortlaut 8 m"))

    text = _cited(f"7 m [{licensed}] und 8 m [{private}]", registry)
    assert text.count(":cite[") == 2 and "Wortlaut" not in text and "quote=" not in text


def test_a_quote_the_server_did_not_find_is_left_out(registry):
    first = with_page_citations("38 m [S2]", registry, german=True)
    assert first.quotes == {"Die Fluchtweglänge beträgt 38 m."}

    assert (
        _cited("38 m [S2]", registry, without=first.quotes)
        == f'38 m :cite[Konzept, S. 2]{{document="{STORED}" page="2"}}'
    )


@pytest.mark.parametrize("vector", WRITTEN, ids=[vector["citation"]["label"] for vector in WRITTEN])
def test_a_source_is_written_as_the_workspace_reads_it(vector):
    place = {name: value for name, value in vector["citation"].items() if name != "quote"}
    assert written_citation(Place(**place), vector["citation"]["quote"]) == vector["written"]


@pytest.mark.parametrize("vector", BEHIND, ids=[vector["is"] for vector in BEHIND])
def test_the_words_behind_a_claim_are(vector):
    quote = words_behind(vector["claim"], vector["passage"])
    assert quote == vector["quote"]
    assert quote is None or len(quote) <= QUOTE_CHARS

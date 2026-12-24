from __future__ import annotations

import re
from types import SimpleNamespace

import pytest
from knowledge_layer.browse import phrase_pattern
from knowledge_layer.browse import stemmed_pattern
from knowledge_layer.searched_text import searched_text
from knowledge_layer.vector_store import literal_tokens
from knowledge_layer.vector_store import rebuild
from knowledge_layer.vector_store import retrieval
from knowledge_layer.vector_store.payload import build_payload
from knowledge_layer.vector_store.schema import BM25_DEFAULT_LENGTH
from knowledge_layer.vector_store.schema import LEXICAL
from knowledge_layer.vector_store.store import QdrantStore
from knowledge_layer_testing.vector_store import TEST_OFFICE
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import write

SCOPE = "proj_torn"
PAGES = {
    "torn.pdf": "Der Nachweis Stell-\nplatz Anzahl liegt bei. Die Gän-\nge sind breit.",
    "soft.pdf": "Der Nachweis Stell\u00adplatz Anzahl liegt bei.",
    "whole.pdf": "Der Nachweis Stellplatz Anzahl liegt bei.",
    "apart.pdf": "Der Nachweis Stell platz Anzahl liegt bei. Der Gang ist schmal.",
}


@pytest.mark.parametrize(
    ("stored", "searched"),
    [
        ("Die Gän-\nge sind breit.", "Die Gänge sind breit."),
        ("Die Gän- \n  ge sind breit.", "Die Gänge sind breit."),
        ("Die Gän-\r\nge", "Die Gänge"),
        ("Die Gän\u00adge sind breit.", "Die Gänge sind breit."),
        ("Die Gän\u00ad\nge", "Die Gänge"),
        ("nach OIB-\nRichtlinie 2", "nach OIB-\nRichtlinie 2"),
        ("nach OIB-Richtlinie 2", "nach OIB-Richtlinie 2"),
        ("Brand-\nund Schallschutz", "Brand-\nund Schallschutz"),
        ("Ein-\noder Ausgang", "Ein-\noder Ausgang"),
        ("Stufe 1-\n2", "Stufe 1-\n2"),
        ("Absatz -\nneu", "Absatz -\nneu"),
    ],
)
def test_the_searched_text_joins_a_word_torn_at_a_line_end_and_keeps_a_compound(stored: str, searched: str) -> None:
    assert searched_text(stored) == searched


@pytest.mark.parametrize(
    "stored", ["Die Gän-\nge sind breit.", "Die Gän\u00adge sind breit.", "Die Gän- \nge", "Die Gaen\u00adge"]
)
def test_a_literal_word_is_found_where_the_page_tears_it(stored: str) -> None:
    assert re.compile(phrase_pattern(["Gänge"])).search(stored)
    assert re.compile(stemmed_pattern(["Gänge"])).search(stored)


def test_the_match_stands_in_the_shown_text_whole_with_its_tear() -> None:
    shown = "Die Gän-\nge sind breit."
    found = re.compile(phrase_pattern(["Gänge sind"])).search(shown)
    assert found is not None and found.group() == "Gän-\nge sind"


def test_a_tear_is_no_match_where_the_word_is_another_or_a_hyphen_stands_alone() -> None:
    pattern = re.compile(phrase_pattern(["Gänge"]))
    assert not pattern.search("Die Gän ge")
    assert not pattern.search("Die Gän-ge")
    assert not re.compile(phrase_pattern(["weg"])).search("w-\neg")


def test_the_prefilter_still_names_the_whole_words_of_a_phrase() -> None:
    assert literal_tokens(phrase_pattern(["Nachweis Stellplatz Anzahl"])) == [["stellplatz"]]
    assert literal_tokens(phrase_pattern(["OIB-Richtlinie 2"])) == [["richtlinie"]]


def test_the_stored_payload_shows_the_text_as_read_and_searches_it_joined() -> None:
    payload = build_payload("proj_a", record("Die Gän-\nge und OIB-\nRichtlinie", "a.pdf"))
    assert payload["text"] == "Die Gän-\nge und OIB-\nRichtlinie"
    assert payload["text_stem"] == "Die Gänge und OIB-\nRichtlinie"


def test_the_lexical_channel_and_a_rebuild_read_the_joined_text() -> None:
    point = QdrantStore._point(SCOPE, record("Die Gän-\nge", "a.pdf"), None)
    assert point.vector[LEXICAL].text == "Die Gänge"
    old = SimpleNamespace(payload={"text": "Die Gän-\nge", "text_stem": "Die Gän-\nge"}, vector={"dense": [0.0]})
    assert rebuild._copied_payload(old)["text_stem"] == "Die Gänge"
    assert rebuild._copied_vector(old, BM25_DEFAULT_LENGTH, relex_all=False)[LEXICAL].text == "Die Gänge"
    whole = SimpleNamespace(payload={"text": "Die Gänge"}, vector={"dense": [0.0], LEXICAL: "as stored"})
    assert rebuild._copied_vector(whole, BM25_DEFAULT_LENGTH, relex_all=False) is whole.vector


@pytest.fixture
def torn_pages(qdrant_store, reads_as_an_office) -> None:
    write(SCOPE, [record(text, name) for name, text in PAGES.items()], {"organization_id": TEST_OFFICE})


def _found(pattern: str, **kwargs) -> set[str]:
    hits = retrieval.find_text(SCOPE, pattern, None, 100, office_id=TEST_OFFICE, **kwargs)
    return {hit.payload["file_name"] for hit in hits}


def test_a_torn_word_inside_a_phrase_is_found_with_the_prefilter_as_without(torn_pages, monkeypatch) -> None:
    pattern = phrase_pattern(["Nachweis Stellplatz Anzahl"])
    assert retrieval._text_prefilter(SCOPE, pattern)
    narrowed = _found(pattern)
    monkeypatch.setattr(retrieval, "_text_prefilter", lambda scope, pattern, **_: [])
    assert narrowed == _found(pattern) == {"torn.pdf", "soft.pdf", "whole.pdf"}


def test_a_stemmed_search_reaches_a_word_the_page_tears(torn_pages) -> None:
    assert _found(phrase_pattern(["Gang"]), stem_phrases=["Gang"]) == {"torn.pdf", "apart.pdf"}

from __future__ import annotations

import pytest
from public_sources.lookup import Locus

from agent.knowledge.law_lookup.address import _first_section
from agent.knowledge.law_lookup.address import _list_from
from agent.knowledge.law_lookup.locus import compile_grammar
from agent.knowledge.law_lookup.sections import split_sections
from agent.knowledge.law_lookup.sections import subsection_body
from agent.knowledge.law_lookup.sections import subsection_numbers

_LOCUS = Locus(
    units=({"sign": "Art", "forms": ("Article", "Art"), "dot": True},),
    subsection=("para", "paragraph"),
    item=("point",),
    conjunctions=("and",),
    range_words=("to",),
    see_also=("see",),
)
_GRAMMAR = compile_grammar(_LOCUS)


def _sections_named(text: str) -> tuple[str, ...]:
    kind, _number, where = _first_section(text, _GRAMMAR)
    return _list_from(text, kind, where, _GRAMMAR)[0]


def test_a_list_and_a_range_read_in_the_records_words():
    assert _sections_named("Article 5 and 7 of the Act") == ("5", "7")
    assert _sections_named("Art. 3 to 5 of the Act") == ("3", "4", "5")
    assert _sections_named("Art. 3-5") == ("3", "4", "5")


def test_a_part_after_a_provision_is_a_qualifier_not_a_provision():
    assert _sections_named("Article 5 para 2 and 3 of the Act") == ("5",)
    assert _GRAMMAR.subsection.search("Article 5 paragraph 2").group(1) == "2"


@pytest.mark.parametrize(
    ("mark", "inserted", "text"),
    [
        ("({number})", "2a", "Article 3. (1) One.\n(2) Two of 1 kind.\n(2a) Inserted.\nArticle 4. (1) Next."),
        ("{number} ", "2bis", "Article 3. 1 One.\n2 Two of 1 kind.\n2bis Inserted.\nArticle 4. 1 Next."),
        ("{number}. ", "2-bis", "Article 3. 1. One.\n2. Two of 1 kind.\n2-bis. Inserted.\nArticle 4. 1. Next."),
    ],
)
def test_the_record_says_how_a_subsection_number_is_written(mark, inserted, text):
    grammar = compile_grammar(
        _LOCUS.model_copy(update={"subsection_mark": mark, "inserted_suffixes": ("bis", "-bis", "ter", "-ter")})
    )
    article, _next = split_sections(text, grammar)

    assert subsection_numbers(article.body, grammar) == ["1", "2", inserted]
    assert subsection_body(article, "2", grammar)[0].endswith("Two of 1 kind.")
    assert subsection_body(article, inserted, grammar)[0].endswith("Inserted.")


@pytest.mark.parametrize("line", ["2.5 metres is the least height.", "2nd floors count.", "12 metres"])
def test_a_figure_that_opens_a_line_is_no_mark_with_a_full_stop(line):
    grammar = compile_grammar(_LOCUS.model_copy(update={"subsection_mark": "{number}. "}))

    assert subsection_numbers(f"Article 3. 1. One.\n{line}", grammar) == ["1"]


def test_the_text_splits_on_the_records_sign():
    text = "Scope\nArticle 1. (1) This Act applies.\n(2) It binds.\nArticle 2. Definitions follow."
    sections = split_sections(text, _GRAMMAR)
    assert [s.label for s in sections] == ["Art 1", "Art 2"]
    assert subsection_body(sections[0], "2", _GRAMMAR) == ("(2) It binds.", "2")

from __future__ import annotations

import re

import pytest

from agent.common.answer_markdown_stream import MarkdownAnswerStream
from agent.common.answer_markdown_stream import read_answer

ANSWER = (
    "topic: Fluchtweg\n"
    "verdict: höchstens 40 m\n"
    "\n"
    "In **GK 4** gilt ein Fluchtweg von höchstens 40 m [1, 2].\n"
    "\n"
    "```card\n"
    '{"type": "table", "rows": [["GK 4", "40 m [1]"]]}\n'
    "```\n"
    "\n"
    "Ein Beispiel `code [3]` und ein Block:\n"
    "\n"
    "```python\n"
    "## Quellen\n"
    "```\n"
    "\n"
    "Danach die Treppe [2].\n"
    "\n"
    "**Quellen:**\n"
    "- [1] oib-rl_2_ausgabe_mai_2023.pdf, p.12\n"
    "- [2] oib-rl_2_ausgabe_mai_2023.pdf, p.13\n"
)


def _chunked(text: str, size: int) -> tuple[list[str], MarkdownAnswerStream, list[bool]]:
    reader = MarkdownAnswerStream()
    deltas, masthead_before = [], []
    for start in range(0, len(text), size):
        delta = reader.feed(text[start : start + size])
        deltas.append(delta)
        masthead_before.append(not delta or reader.masthead is not None)
    deltas.append(reader.finish())
    return deltas, reader, masthead_before


def test_the_whole_answer_reads_into_masthead_prose_cards_and_sources():
    answer = read_answer(ANSWER)
    assert answer.fields == {"topic": "Fluchtweg", "verdict": "höchstens 40 m"}
    assert answer.prose.startswith("In **GK 4** gilt ein Fluchtweg von höchstens 40 m [1][2].\n\n[[card:1]]\n\nEin")
    assert "```python\n## Quellen\n```" in answer.prose  # a heading inside code is code
    assert answer.prose.rstrip().endswith("Danach die Treppe [2].")
    assert answer.sources_text.startswith("**Quellen:**\n- [1]")
    assert answer.cards == ({"type": "table", "rows": [["GK 4", "40 m [1]"]]},)


@pytest.mark.parametrize("size", [1, 2, 3, 5, 7, 11, 16, 64, 4096])
def test_every_chunking_streams_exactly_what_the_whole_answer_reads(size):
    deltas, reader, masthead_before = _chunked(ANSWER, size)
    assert "".join(deltas) == read_answer(ANSWER).prose
    assert reader.answer() == read_answer(ANSWER)
    assert all(masthead_before), "the masthead is read before the first word streams"


@pytest.mark.parametrize("size", [1, 2, 3, 5])
def test_no_delta_carries_half_a_marker_the_front_matter_a_fence_or_the_sources(size):
    deltas, _, _ = _chunked(ANSWER, size)
    for delta in deltas:
        assert not re.search(r"\[\d*$|\[\[[^\]]*$", delta), delta
        assert "topic:" not in delta and "verdict:" not in delta
        assert "```card" not in delta and '"type"' not in delta
        assert "Quellen:**" not in delta and "p.12" not in delta


def test_markdown_without_a_header_streams_from_the_first_word():
    reader = MarkdownAnswerStream()
    first = reader.feed("Treppen in Gebäudeklasse 4 brauchen eine lichte Höhe ")
    assert first.startswith("Treppen") and reader.header_read and reader.masthead is None
    reader.feed("von 2,10 m.\n\ntopic: kein Kopf mehr\n")
    reader.finish()
    assert "topic: kein Kopf mehr" in reader.emitted  # only the top lines are the header


def test_the_header_is_read_the_moment_its_lines_close():
    reader = MarkdownAnswerStream()
    assert reader.feed("topic: Flucht") == "" and not reader.header_read
    assert reader.feed("weg\nVerdict: 40 m\n") == "" and not reader.header_read
    reader.feed("\nIn")
    assert reader.header_read and reader.masthead == {"topic": "Fluchtweg", "verdict": "40 m"}


def test_only_topic_and_verdict_are_header_lines():
    answer = read_answer("topic: Fluchtweg\nsummary: Kurz.\n\nText.")
    assert answer.fields == {"topic": "Fluchtweg"}
    assert answer.prose == "summary: Kurz.\n\nText."


def test_a_repeated_key_ends_the_header():
    answer = read_answer("topic: A\ntopic: B\nText.")
    assert answer.fields == {"topic": "A"} and answer.prose == "topic: B\nText."


def test_a_broken_card_keeps_its_place_and_reads_as_no_card():
    answer = read_answer('Vorher.\n\n```card\n{"type": "table",\n```\n\nNachher.\n\n```card\n{"type": "fact"}\n```')
    assert answer.prose == "Vorher.\n\n[[card:1]]\n\nNachher.\n\n[[card:2]]"
    assert answer.cards == (None, {"type": "fact"})


def test_a_card_fence_never_closed_is_one_broken_card():
    answer = read_answer('Vorher.\n\n```card\n{"type": "ta')
    assert answer.prose == "Vorher.\n\n[[card:1]]" and answer.cards == (None,)


def test_the_placeholders_count_on_after_the_cards_tools_handed_out():
    answer = read_answer('Der Entwurf [[card:1]].\n\n```card\n{"type": "table"}\n```\n', first_card=2)
    assert answer.prose == "Der Entwurf [[card:1]].\n\n[[card:2]]\n"


def test_a_card_fence_inside_a_code_block_is_code():
    text = '````markdown\n```card\n{"type": "x"}\n```\n````\nEnde.'
    answer = read_answer(text)
    assert answer.cards == () and answer.prose == text


SECTION = (
    "Der Weg misst 40 m [S1].\n\n## Referenzen\n\nDas Büro hat drei Schulen gebaut.\n\n"
    "## Quellen\n\n- [S1] oib.pdf, p.12\n\n## Offen\n\nDie Türbreite fehlt.\n"
)


@pytest.mark.parametrize("size", [1, 3, 7, 16, 4096])
def test_a_sources_heading_takes_only_its_reference_entries(size):
    deltas, reader, _ = _chunked(SECTION, size)
    assert "".join(deltas) == reader.answer().prose == read_answer(SECTION).prose
    assert "## Referenzen\n\nDas Büro hat drei Schulen gebaut." in reader.emitted
    assert reader.emitted.endswith("## Offen\n\nDie Türbreite fehlt.\n")
    assert reader.sources_text.strip() == "## Quellen\n\n- [S1] oib.pdf, p.12"


@pytest.mark.parametrize("size", [1, 5, 4096])
def test_a_sources_heading_at_the_very_end_is_not_shown(size):
    _, reader, _ = _chunked("Fertig.\n\n## Quellen\n", size)
    assert reader.emitted == "Fertig.\n\n"


@pytest.mark.parametrize("marker", ["[S1–S3]", "[S1, Seite 3]", "[S1 und S2]", "[^S1]"])
def test_a_marker_still_being_written_is_held_back(marker):
    reader = MarkdownAnswerStream()
    long_line = "Das gilt für jeden Fluchtweg im ganzen Gebäude. " * 3
    shown = reader.feed(long_line + marker[:-1])
    assert "[" not in shown
    assert reader.feed(marker[-1] + " Punkt.") == marker + " Punkt."


LATE = "Das Modell sagt es so.\n\n---\nverdict: 23 Türen | fertig\n---\n\nDie Liste [1, 2].\n\n---\n\nDanach."
RULE = "Erster Teil.\n\n---\n\nZweiter Teil.\n\n---\nverdict: ohne Ende\n\nDritter Teil.\n---"


@pytest.mark.parametrize("size", [1, 2, 3, 5, 7, 11, 4096])
def test_a_header_below_the_first_words_is_the_header_and_never_shown_raw(size):
    deltas, reader, _ = _chunked(LATE, size)
    assert reader.masthead == {"verdict": "23 Türen | fertig"}
    assert "".join(deltas) == "Das Modell sagt es so.\n\n\nDie Liste [1][2].\n\n---\n\nDanach."
    assert all("verdict" not in delta for delta in deltas)


@pytest.mark.parametrize("size", [1, 2, 3, 5, 7, 11, 4096])
def test_a_rule_between_paragraphs_stays_a_rule(size):
    deltas, reader, _ = _chunked(RULE, size)
    assert ("".join(deltas), reader.masthead) == (RULE, None)

from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.search import edition_changes

from agent.common.family_query import guideline_numbers


@pytest.mark.parametrize(
    "query",
    [
        "Was hat sich in der OIB-Richtlinie 2 Ausgabe 2023 gegenüber 2019 geändert?",
        "Änderungen OIB-Richtlinie 2 Ausgabe Mai 2023 gegenüber April 2019",
        "Was ist neu in der OIB-Richtlinie 1 Ausgabe 2023?",
        "Unterschiede der OIB-Richtlinie 2.3 zwischen 2019 und 2023",
        "Neuerungen der OIB-Richtlinie 3 Ausgabe Mai 2023",
        "Änderungen in der OIB-RL 5 gegenüber der vorherigen Ausgabe",
        "Was ist in der OIB-Richtlinie 6 2023 im Vergleich zur Ausgabe 2019 anders?",
        "Welche Begriffsbestimmungen wurden 2023 geändert?",
        "What changed in OIB guideline 4 between the 2019 and 2023 editions?",
        "What's new in the 2023 edition of OIB guideline 2?",
        "Brandschutz bei Änderungen an bestehenden Gebäuden: was hat sich 2023 geändert?",
    ],
)
def test_a_question_about_what_changed_between_editions_is_a_change_question(query):
    assert edition_changes.asks_for_changes(query)


@pytest.mark.parametrize(
    "query",
    [
        "Fluchtweglänge GK 4",
        "Geländerhöhe OIB-Richtlinie 4 Ausgabe 2019",
        "Brandschutz bei Änderungen an bestehenden Gebäuden",
        "Barrierefreiheit bei Änderungen an bestehenden Bauwerken nach OIB-Richtlinie 4 Ausgabe 2023",
        "Nutzungsänderung eines Dachgeschoßes 2023",
        "Wie unterscheiden sich die Anforderungen an GK 4 und GK 5?",
        "Was gilt anders für Reihenhäuser?",
        "fire safety for a change of use of an existing building, 2023 edition",
        "",
    ],
)
def test_a_rule_question_is_not_a_change_question(query):
    assert not edition_changes.asks_for_changes(query)


def test_the_guidelines_a_question_names_are_read_with_their_parts():
    assert guideline_numbers("Was hat sich in der OIB-RL 2.2 gegenüber 2019 geändert?") == {"2.2"}
    assert guideline_numbers("What changed in OIB guideline 4?") == {"4"}
    assert guideline_numbers("Welche Begriffsbestimmungen wurden geändert?") == frozenset()


def _chunk(file_name: str, doc_class: str | None, **metadata) -> SimpleNamespace:
    return SimpleNamespace(file_name=file_name, metadata={"doc_class": doc_class, **metadata})


RULE = _chunk("oib-rl-2-2023.pdf", "oib_guideline")
CHANGES_2 = _chunk("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", "oib_amendment")
CHANGES_22 = _chunk("aenderungen_oib-rl_2.2_ausgabe_mai_2023.pdf", "oib_amendment")
NOTES = _chunk("oib-rl-2-erlaeuterungen-2023.pdf", "oib_explanatory_note")
RANKED = [RULE, CHANGES_22, NOTES, CHANGES_2]


def test_a_change_question_puts_the_changes_of_the_guideline_it_names_first():
    query = "Was hat sich in der OIB-Richtlinie 2 Ausgabe 2023 geändert?"
    assert edition_changes.changes_first(RANKED, query) == [CHANGES_2, RULE, CHANGES_22, NOTES]


def test_a_change_question_naming_no_guideline_puts_every_change_document_first():
    query = "Welche Begriffsbestimmungen wurden 2023 geändert?"
    assert edition_changes.changes_first(RANKED, query) == [CHANGES_22, CHANGES_2, RULE, NOTES]


GUIDE_2 = _chunk("aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf", "oib_amendment")
SINCE_2019 = "OIB-Richtlinie 2 Ausgabe 2023 wesentliche Änderungen gegenüber Ausgabe 2019"


def test_the_guidelines_own_change_list_leads_the_one_of_its_guide():
    assert edition_changes.changes_first([GUIDE_2, RULE, CHANGES_2], SINCE_2019) == [CHANGES_2, GUIDE_2, RULE]


def test_a_question_about_the_guide_keeps_its_change_list_first():
    query = "Änderungen im Leitfaden zur OIB-Richtlinie 2 seit 2019"
    assert edition_changes.changes_first([GUIDE_2, RULE, CHANGES_2], query) == [GUIDE_2, CHANGES_2, RULE]


def test_a_change_question_leads_with_what_the_change_list_is_and_the_call_that_compares():
    lead = edition_changes.changes_lead([CHANGES_2, GUIDE_2, RULE], SINCE_2019)

    assert lead.startswith('What changed: "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023" is the change list; ')
    assert "marks are not in this text" in lead
    assert lead.endswith('call-operation {"name":"knowledge-search","input":{"query":"OIB-Richtlinie 2"}}\n\n')


def test_a_change_question_about_a_marked_change_list_says_what_the_marks_mean_and_reads_only_its_changes():
    marked = _chunk(
        CHANGES_2.file_name,
        "oib_amendment",
        document_id="doc-2",
        change_marks=[{"start": 0, "end": 4, "kind": "content"}],
        changes_against="Ausgabe April 2019",
    )
    lead = edition_changes.changes_lead([marked, GUIDE_2, RULE], SINCE_2019)

    assert "the passages mark each change against Ausgabe April 2019, as said under the list below." in lead
    assert "[+…+]" not in lead
    assert "marks are not in this text" not in lead
    assert lead.endswith('call-operation {"name":"passage-read","input":{"document":"doc-2","changes":true}}\n\n')


def test_a_change_question_naming_no_guideline_names_the_lists_and_the_call_to_narrow():
    terms = _chunk("aenderungen_oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf", "oib_amendment")
    lead = edition_changes.changes_lead([terms, GUIDE_2, RULE, CHANGES_22], "wesentliche Änderungen gegenüber 2019")

    assert '"Änderungen zu OIB-Richtlinie Begriffsbestimmungen, Ausgabe Mai 2023", "Änderungen zu OIB-' in lead
    assert '"title_contains":"Änderungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023"' in lead


def test_a_rule_question_or_a_search_without_change_lists_has_no_lead():
    assert edition_changes.changes_lead([CHANGES_2], "Fluchtweglänge GK 4") == ""
    assert edition_changes.changes_lead([RULE, NOTES], SINCE_2019) == ""


def test_a_rule_question_keeps_the_order():
    assert edition_changes.changes_first(RANKED, "Fluchtweglänge GK 4") == RANKED


def test_a_search_narrowed_to_change_documents_only_reads_them():
    assert edition_changes.only_change_documents(["aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"])
    assert not edition_changes.only_change_documents(["aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", "oib-rl_2.pdf"])
    assert not edition_changes.only_change_documents(None)
    assert edition_changes.reads_changes("Fluchtweglänge", doc_class="oib_amendment")
    assert not edition_changes.reads_changes("Fluchtweglänge", file_name="oib-rl_2")


async def test_the_change_documents_of_a_named_guideline_are_read_from_the_listing(monkeypatch):
    rows = [
        SimpleNamespace(file_name="aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", doc_class="oib_amendment"),
        SimpleNamespace(file_name="aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf", doc_class="oib_aenderung"),
        SimpleNamespace(file_name="aenderungen_oib-rl_2.2_ausgabe_mai_2023.pdf", doc_class="oib_amendment"),
        SimpleNamespace(file_name="oib-rl_2_ausgabe_mai_2023.pdf", doc_class="oib_guideline"),
    ]

    async def listed(collection):
        return rows

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", listed)
    assert await edition_changes.change_documents_of("base_corpus", frozenset({"2"})) == [
        "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
        "aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf",
    ]
    assert await edition_changes.change_documents_of("base_corpus", frozenset()) == []


async def test_a_failed_listing_names_no_change_document(monkeypatch):
    async def down(collection):
        raise ConnectionError("metadata store down")

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", down)
    assert await edition_changes.change_documents_of("base_corpus", frozenset({"2"})) == []


def _marked(clause: str, content: str, *marks: tuple[int, int, str]) -> SimpleNamespace:
    chunk = _chunk(
        CHANGES_2.file_name,
        "oib_amendment",
        clause_id=clause,
        change_marks=[{"start": start, "end": end, "kind": kind} for start, end, kind in marks],
        changes_against="Ausgabe April 2019",
    )
    chunk.content = content
    return chunk


NEW_CLAUSE = _marked("3.13", "3.13 Photovoltaik", (0, 17, "content"))
RENUMBERED = _marked("7.1.8", "7.1.8 Wirtschaftsgebäude", (0, 5, "editorial"))
UNCHANGED = _marked("12", "12 Bauführungen im Bestand")
BLANK_RUN = _marked("7.3.3", "7.3.3 Decken ", (12, 13, "content"))


def test_a_change_question_ranks_content_marks_before_editorial_ones_and_drops_unchanged_text():
    pool = [UNCHANGED, RENUMBERED, RULE, BLANK_RUN, NEW_CLAUSE]

    kept = edition_changes.without_unchanged(pool, SINCE_2019)

    assert kept == [RENUMBERED, RULE, NEW_CLAUSE]
    assert edition_changes.changes_first(kept, SINCE_2019) == [NEW_CLAUSE, RENUMBERED, RULE]


def test_a_rule_question_keeps_the_unchanged_text_of_a_change_list():
    assert edition_changes.without_unchanged([UNCHANGED, RULE], "Fluchtweglänge GK 4") == [UNCHANGED, RULE]


def test_a_change_list_read_before_marks_were_kept_stays_in_the_answer():
    assert edition_changes.without_unchanged([CHANGES_2], SINCE_2019) == [CHANGES_2]


async def test_the_marked_passages_of_the_named_change_lists_are_fetched_in_reading_order():
    asked = []

    async def fetch(**arguments):
        asked.append(arguments)
        return [UNCHANGED, NEW_CLAUSE, RENUMBERED]

    store = SimpleNamespace(fetch=fetch)
    found = await edition_changes.marked_passages(store, "base_corpus", {"chunking": {"$ne": "x"}}, ["a.pdf"])

    assert found == [NEW_CLAUSE, RENUMBERED]
    assert asked[0]["filters"] == {"$and": [{"chunking": {"$ne": "x"}}, {"file_name": {"$eq": "a.pdf"}}]}
    assert asked[0]["order_by"] == "reading_order"
    assert edition_changes.MARKS_READ_PARTLY not in NEW_CLAUSE.metadata
    assert await edition_changes.marked_passages(store, "base_corpus", None, []) == []


async def test_each_change_list_is_fetched_on_its_own_and_one_read_to_the_cap_says_so(monkeypatch):
    monkeypatch.setattr(edition_changes, "MARKED_REACH", 3)
    first, second = _marked("3.13", "3.13 PV", (0, 7, "content")), _marked("4.1", "4.1 Wand", (0, 8, "content"))
    lists = {"a.pdf": [UNCHANGED, first, UNCHANGED], "b.pdf": [second]}

    async def fetch(**arguments):
        return lists[arguments["filters"]["file_name"]["$eq"]]

    found = await edition_changes.marked_passages(SimpleNamespace(fetch=fetch), "base_corpus", None, ["a.pdf", "b.pdf"])

    assert found == [first, second]
    assert first.metadata[edition_changes.MARKS_READ_PARTLY] == 3
    assert edition_changes.MARKS_READ_PARTLY not in second.metadata
    first.metadata["document_id"] = "doc-2"
    lead = edition_changes.changes_lead([first], SINCE_2019)
    assert "These hits hold the marks of its first 3 passages only." in lead


def _on_page(clause: str, page: int, kind: str) -> SimpleNamespace:
    chunk = _marked(clause, f"{clause} Text", (0, len(clause), kind))
    chunk.page_number = page
    return chunk


def test_the_marked_passages_read_in_page_order_within_content_and_editorial_marks():
    late, early, middle = _on_page("11", 23, "content"), _on_page("0", 4, "content"), _on_page("3.13", 8, "content")
    renumbered = _on_page("7.1.8", 15, "editorial")

    ranked = edition_changes.changes_first([late, renumbered, RULE, early, middle], SINCE_2019)

    assert ranked == [early, middle, late, renumbered, RULE]


def _marked_at(page: int, clause: str, content_type: str = "text", kind: str = "content") -> SimpleNamespace:
    chunk = _chunk(
        CHANGES_2.file_name,
        "oib_amendment",
        clause_id=clause,
        change_marks=[{"start": 0, "end": 4, "kind": kind}],
    )
    chunk.content, chunk.page_number, chunk.content_type = "neu: Text", page, content_type
    return chunk


def test_a_change_question_about_the_tables_puts_the_changed_tables_first_and_the_editorial_ones_next():
    clauses = [_marked_at(6, "3.4.5"), _marked_at(20, "7.8.4"), _marked_at(28, "Tabelle 2b", "table")]
    fifth, sixth = _marked_at(32, "Tabelle 5", "table", "editorial"), _marked_at(34, "Tabelle 6", "table")
    query = "Änderungen in den Tabellen OIB-Richtlinie 2 Ausgabe 2023 gegenüber 2019"

    tables_first = [clauses[2], sixth, fifth, clauses[0], clauses[1]]
    assert edition_changes.changes_first([*clauses, sixth, fifth], query) == tables_first
    assert edition_changes.changes_first([*clauses, sixth, fifth], SINCE_2019) == [*clauses, sixth, fifth]


def test_a_table_read_without_marks_never_stands_ahead_of_a_marked_passage():
    unread = _chunk(CHANGES_2.file_name, "oib_amendment", clause_id="Tabelle 2a")
    unread.content, unread.page_number, unread.content_type = "Tabelle 2a: Treppenhäuser", 27, "table"
    content, editorial = _marked_at(28, "Tabelle 2b", "table"), _marked_at(32, "Tabelle 5", "table", "editorial")
    clause = _marked_at(6, "3.4.5")
    query = "Änderungen in den Tabellen OIB-Richtlinie 2 Ausgabe 2023 gegenüber 2019"

    ranked = edition_changes.changes_first([unread, clause, editorial, content], query)

    assert ranked == [content, editorial, clause, unread]


def test_a_table_read_without_marks_stands_behind_a_passage_changed_only_editorially():
    unread = _chunk(CHANGES_2.file_name, "oib_amendment", clause_id="Tabelle 2a")
    unread.content, unread.page_number, unread.content_type = "Tabelle 2a: Treppenhäuser", 27, "table"
    renumbered = _marked_at(15, "7.1.8", kind="editorial")
    query = "Änderungen in den Tabellen OIB-Richtlinie 2 Ausgabe 2023 gegenüber 2019"

    assert edition_changes.changes_first([unread, renumbered], query) == [renumbered, unread]

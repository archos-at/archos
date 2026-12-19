from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search import each_part_kept
from knowledge_layer.search import held_clauses
from knowledge_layer.search import kept_together
from knowledge_layer.search import named_clauses

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

RULES, NOTES, HIGH = "edition:rl2-2023", "edition:rl2-notes-2023", "edition:rl2-3-2023"
SITE = (
    EditionUse(work_id="work:rl2", edition_id=RULES, role="binding", via="territory", title="Brandschutz"),
    EditionUse(
        work_id="work:rl2-notes",
        edition_id=NOTES,
        role="interpretation",
        via="none",
        title="Erläuternde Bemerkungen zu Richtlinie 2",
        related_edition_id=RULES,
    ),
    EditionUse(
        work_id="work:rl2-3",
        edition_id=HIGH,
        role="binding",
        via="territory",
        title="Brandschutz bei Gebäuden mit einem Fluchtniveau von mehr als 22 m",
        designation="OIB-Richtlinie 2.3",
        scope_unsettled=True,
    ),
)


@pytest.fixture(autouse=True)
def _site():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=SITE))
    yield
    set_turn_knowledge_context(None)


def _at(name: str, edition: str | None, clause: str | None = None, table_part: int = 0) -> SimpleNamespace:
    metadata = {"knowledge_edition_id": edition, "clause_id": clause, "page_label": "5", "table_part": table_part}
    metadata["content_type"] = "table" if table_part else "text"
    return SimpleNamespace(name=name, chunk_id=name, metadata=metadata)


SENTENCE = _at("3.1.1 sentence", RULES, "3.1.1")
TABLE = _at("3.1.1 table", RULES, "3.1.1", table_part=1)


def _names(chunks: list) -> list[str]:
    return [chunk.name for chunk in chunks]


def test_the_parts_of_a_cut_clause_stand_together_in_reading_order():
    ranked = [TABLE, _at("rule 3.1.5", RULES, "3.1.5"), _at("note on 3.1.1", NOTES, "3.1.1"), SENTENCE]
    assert _names(binding_editions_first(ranked, "Brandabschnitte")) == [
        "3.1.1 sentence",
        "3.1.1 table",
        "rule 3.1.5",
        "note on 3.1.1",
    ]


def test_the_other_parts_of_a_cut_table_keep_their_own_rank():
    ranked = [TABLE, _at("rule 3.1.5", RULES, "3.1.5"), _at("3.1.1 table 2", RULES, "3.1.1", table_part=2), SENTENCE]
    assert _names(binding_editions_first(ranked, "Brandabschnitte")) == [
        "3.1.1 sentence",
        "3.1.1 table",
        "rule 3.1.5",
        "3.1.1 table 2",
    ]


def test_the_rerank_cut_keeps_the_other_part_of_a_clause_and_the_rule_of_a_note():
    ranked = [TABLE, _at("note on 5.1.1", NOTES, "5.1.1"), _at("rule 7.3.2", RULES, "7.3.2"), SENTENCE]
    ranked.append(_at("rule 5.1.1", RULES, "5.1.1"))
    assert _names(each_part_kept(ranked, 2, "Brandabschnitte")) == [
        "3.1.1 table",
        "note on 5.1.1",
        "3.1.1 sentence",
        "rule 5.1.1",
    ]


def test_a_clause_named_by_its_number_comes_first_unless_its_part_is_out_of_scope():
    ranked = [SENTENCE, _at("high 3.1.5", HIGH, "3.1.5"), _at("note on 3.1.5", NOTES, "3.1.5")]
    ranked.append(_at("rule 3.1.5", RULES, "3.1.5"))
    assert _names(binding_editions_first(ranked, "OIB 2 Punkt 3.1.5 Überragung"))[:2] == [
        "rule 3.1.5",
        "3.1.1 sentence",
    ]


@pytest.mark.parametrize(
    ("query", "named"),
    [
        ("Punkt 3.1.5 der OIB-Richtlinie 2", {"3.1.5"}),
        ("OIB-RL 2.3 Punkt 4.1.1 und 4.1.3", {"4.1.1", "4.1.3"}),
        ("1.200 m² Netto-Grundfläche, 2,50 m Raumhöhe, Stand 19.12.2026", set()),
        ("Fluchtweglänge OIB-RL 2.3", set()),
        ("Raumhöhe 2.5 m, lichte Höhe 2.10 m, am 1.1.24, Leitfaden 2.3", set()),
        ("Pkt.3.1.5 und 3.1.5,3.1.6", {"3.1.5", "3.1.6"}),
        ("OIB-RL 2.3 Punkt 2.3", {"2.3"}),
        ("Stichtag 1.1.24, Raumhöhe 2.5 Meter, Brüstung 1.10 Meter hoch", set()),
        ("Punkt 1.1.24", {"1.1.24"}),
    ],
)
def test_a_clause_number_is_told_from_a_guideline_number_an_area_and_a_date(query, named):
    assert named_clauses(query) == named


def test_the_cap_keeps_a_rule_beside_its_note_and_a_part_beside_its_clause():
    fillers = [_at(f"filler {number}", RULES, f"7.{number}.1") for number in range(1, 4)]
    capped = [_at("rule 5.1.4", RULES, "5.1.4"), _at("note on 5.1.1", NOTES, "5.1.1"), TABLE, *fillers]
    ordered = [*capped, _at("rule 5.1.1", RULES, "5.1.1"), SENTENCE]
    assert _names(kept_together(capped, ordered, "Fluchtweglänge")) == [
        "rule 5.1.4",
        "rule 5.1.1",
        "note on 5.1.1",
        "3.1.1 sentence",
        "3.1.1 table",
        "filler 1",
    ]


def test_the_cap_brings_back_no_bare_heading_and_keeps_every_real_hit():
    capped = [SENTENCE, _at("rule 4.1", RULES, "4.1"), _at("rule 4.2", RULES, "4.2")]
    heading = _at("3.1.1 heading", RULES, "3.1.1")
    heading.content_type, heading.content = "text", "Brandschutz \u203a 3.1.1 Brandabschnitte"
    assert kept_together(capped, [*capped, heading], "Brandabschnitte") == capped


def test_the_cap_keeps_a_rule_that_is_only_a_table_beside_its_note():
    fillers = [_at(f"filler {number}", RULES, f"7.{number}.1") for number in range(1, 5)]
    capped = [_at("note on 5.1.1", NOTES, "5.1.1"), *fillers]
    ordered = [*capped, _at("rule 5.1.1 table", RULES, "5.1.1", table_part=1)]
    assert _names(kept_together(capped, ordered, "Fluchtweglänge"))[:2] == ["rule 5.1.1 table", "note on 5.1.1"]


def test_the_rerank_cut_keeps_a_rule_that_is_only_a_table():
    ranked = [_at("note on 5.1.1", NOTES, "5.1.1"), _at("rule 7.3.2", RULES, "7.3.2")]
    ranked += [
        _at("rule 5.1.1 table", RULES, "5.1.1", table_part=1),
        _at("rule 5.1.1 table 2", RULES, "5.1.1", table_part=2),
    ]
    assert _names(each_part_kept(ranked, 2, "Fluchtweglänge")) == ["note on 5.1.1", "rule 7.3.2", "rule 5.1.1 table"]


def test_a_full_cap_drops_a_rule_and_its_note_together_never_one_of_them():
    capped = [TABLE, _at("filler", RULES, "7.1.1"), _at("note on 5.1.1", NOTES, "5.1.1")]
    ordered = [*capped, SENTENCE, _at("rule 5.1.1", RULES, "5.1.1")]
    assert _names(kept_together(capped, ordered, "Brandabschnitte")) == ["3.1.1 sentence", "3.1.1 table", "filler"]


def test_a_bundle_the_cap_drops_leaves_no_other_passage_of_its_note_behind():
    capped = [TABLE, _at("note on 5.1.1", NOTES, "5.1.1"), _at("more of the note on 5.1.1", NOTES, "5.1.1")]
    ordered = [*capped, SENTENCE, _at("rule 5.1.1", RULES, "5.1.1")]
    assert _names(kept_together(capped, ordered, "Brandabschnitte")) == ["3.1.1 sentence", "3.1.1 table"]


def test_a_full_cap_keeps_a_rule_its_note_found_in_the_cap_already():
    capped = [
        TABLE,
        _at("note on 5.1.1", NOTES, "5.1.1"),
        _at("filler", RULES, "7.1.1"),
        _at("rule 5.1.1", RULES, "5.1.1"),
    ]
    names = _names(kept_together(capped, [*capped, SENTENCE], "Brandabschnitte"))
    assert names == ["3.1.1 sentence", "3.1.1 table", "note on 5.1.1", "rule 5.1.1"]


def test_the_cap_keeps_the_place_held_for_a_part_out_of_scope():
    capped = [_at("rule 5.1.4", RULES, "5.1.4"), _at("note on 5.1.1", NOTES, "5.1.1"), _at("high 4.1.1", HIGH, "4.1.1")]
    ordered = [*capped, _at("rule 5.1.1", RULES, "5.1.1")]
    assert _names(kept_together(capped, ordered, "Fluchtweglänge")) == ["rule 5.1.1", "note on 5.1.1", "high 4.1.1"]


def test_the_cap_holds_one_place_per_part_out_of_scope_not_every_passage_of_it():
    capped = [_at("rule 5.1.4", RULES, "5.1.4"), _at("note on 5.1.1", NOTES, "5.1.1")]
    capped += [_at("high 4.1.1", HIGH, "4.1.1"), _at("high 4.1.2", HIGH, "4.1.2")]
    names = _names(kept_together(capped, [*capped, _at("rule 5.1.1", RULES, "5.1.1")], "Fluchtweglänge"))
    assert names == ["rule 5.1.4", "rule 5.1.1", "note on 5.1.1", "high 4.1.1"]


def test_the_cap_brings_no_rule_of_a_part_out_of_scope_and_nothing_when_nothing_was_cut():
    capped = [_at("rule 5.1.4", RULES, "5.1.4"), _at("high 4.1.1", HIGH, "4.1.1")]
    assert kept_together(capped, list(capped), "Fluchtweglänge") == capped


def test_the_clauses_held_are_the_numbered_binding_ones_of_the_parts_in_scope():
    pool = [SENTENCE, TABLE, _at("note on 5.1.1", NOTES, "5.1.1"), _at("table 2a", RULES, "Tabelle 2a")]
    pool += [_at("rule 5.1.1", RULES, "5.1.1"), _at("high 4.1.1", HIGH, "4.1.1")]
    assert held_clauses(pool, "Fluchtweglänge") == {RULES: ["3.1.1", "5.1.1"]}
    assert held_clauses(pool, "Fluchtweglänge OIB-RL 2.3") == {RULES: ["3.1.1", "5.1.1"], HIGH: ["4.1.1"]}


GUIDELINES = (
    EditionUse(
        work_id="work:rl4",
        edition_id="edition:rl4-2023",
        role="binding",
        via="territory",
        designation="OIB-Richtlinie 4",
        title="Nutzungssicherheit und Barrierefreiheit",
    ),
    EditionUse(
        work_id="work:rl5",
        edition_id="edition:rl5-2023",
        role="binding",
        via="territory",
        designation="OIB-Richtlinie 5",
        title="Schallschutz",
    ),
)
ACROSS = [
    _at("rl4 3.1", "edition:rl4-2023", "3.1"),
    _at("rl5 2.3", "edition:rl5-2023", "2.3"),
    _at("rl4 2.3", "edition:rl4-2023", "2.3"),
]


@pytest.mark.parametrize("query", ["Punkt 2.3 der OIB-RL 4", "Was steht in Punkt 2.3?"])
def test_a_named_clause_comes_first_only_in_the_guideline_named_or_else_the_leading_one(query):
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=GUIDELINES))
    assert _names(binding_editions_first(ACROSS, query)) == ["rl4 2.3", "rl4 3.1", "rl5 2.3"]


def test_a_named_clause_comes_first_only_in_the_edition_named():
    rules = EditionUse(
        work_id="work:rl2",
        edition_id=RULES,
        role="binding",
        via="territory",
        designation="OIB-Richtlinie 2",
        edition_label="Ausgabe 2023",
    )
    old = EditionUse(
        work_id="work:rl2",
        edition_id="edition:rl2-2019",
        role="information",
        via="none",
        designation="OIB-Richtlinie 2",
        edition_label="Ausgabe 2019",
    )
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=(rules, old)))
    ranked = [_at("2023 3.1.5", RULES, "3.1.5"), _at("2019 3.1.1", "edition:rl2-2019", "3.1.1")]
    ranked.append(_at("2019 3.1.5", "edition:rl2-2019", "3.1.5"))
    assert _names(binding_editions_first(ranked, "OIB-RL 2 Ausgabe 2019 Punkt 3.1.5")) == [
        "2019 3.1.5",
        "2019 3.1.1",
        "2023 3.1.5",
    ]

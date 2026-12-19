from __future__ import annotations

from dataclasses import replace
from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search import each_part_kept
from knowledge_layer.search import named_editions
from knowledge_layer.search import parts_out_of_scope
from knowledge_layer.search import rules_missing
from knowledge_layer.search import site_editions

from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

RULE_OLD, RULE_NEW = "edition:rl2-2019", "edition:rl2-2023"
NOTES_OLD, NOTES_NEW = "edition:rl2-notes-2019", "edition:rl2-notes-2023"
TERMS = "edition:terms-2023"


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _use(work: str, edition: str, role: str, label: str | None = None) -> EditionUse:
    return EditionUse(work_id=work, edition_id=edition, role=role, via="territory", edition_label=label)


def _site(*uses: EditionUse, gate: str = "core") -> None:
    set_turn_knowledge_context(KnowledgeContext(gate=gate, uses=uses))


STYRIA = (
    _use("work:rl2", RULE_OLD, "binding"),
    _use("work:rl2", RULE_NEW, "guidance", "Ausgabe Mai 2023"),
    _use("work:rl2-notes", NOTES_OLD, "interpretation"),
    _use("work:terms", TERMS, "information"),
)


def _hit(name: str, edition: str | None) -> SimpleNamespace:
    return SimpleNamespace(name=name, metadata={"knowledge_edition_id": edition} if edition else {})


RANKED = [
    _hit("newer rule", RULE_NEW),
    _hit("notes on the newer rule", NOTES_NEW),
    _hit("project plan", None),
    _hit("notes on the binding rule", NOTES_OLD),
    _hit("binding rule", RULE_OLD),
    _hit("definition", TERMS),
]


def _order(query: str = "Fluchtweglänge") -> list[str]:
    return [hit.name for hit in binding_editions_first(RANKED, query)]


def test_without_a_binding_edition_the_reranked_order_stands():
    assert _order() == [hit.name for hit in RANKED]
    _site(_use("work:rl2", RULE_OLD, "guidance"))
    assert _order() == [hit.name for hit in RANKED]


def test_a_gate_that_may_not_bind_keeps_the_order():
    _site(*STYRIA, gate="site_unknown")
    assert _order() == [hit.name for hit in RANKED]


def test_editions_beside_the_binding_one_go_behind_and_are_never_dropped():
    _site(*STYRIA)
    assert _order() == [
        "project plan",
        "notes on the binding rule",
        "binding rule",
        "definition",
        "newer rule",
        "notes on the newer rule",
    ]


def test_a_question_naming_an_edition_keeps_it_in_place():
    _site(*STYRIA)
    assert _order("Fluchtweglänge Ausgabe 2023")[:2] == ["newer rule", "notes on the newer rule"]


def test_the_site_texts_are_the_binding_editions_and_their_notes():
    assert site_editions() == []
    _site(*STYRIA)
    assert site_editions() == [RULE_OLD, NOTES_OLD]
    _site(*STYRIA, gate="site_unknown")
    assert site_editions() == []
    _site(_use("work:rl2-notes", NOTES_OLD, "interpretation"))
    assert site_editions() == []


HIGH = "edition:rl2-3-2019"
SCOPED_SITE = (
    EditionUse(work_id="work:rl2", edition_id=RULE_OLD, role="binding", via="relation", title="Brandschutz"),
    EditionUse(
        work_id="work:rl2-3",
        edition_id=HIGH,
        role="binding",
        via="relation",
        title="Brandschutz bei Gebäuden mit einem Fluchtniveau von mehr als 22 m",
        designation="OIB-Richtlinie 2.3",
        scope_unsettled=True,
    ),
    EditionUse(
        work_id="work:rl2-3-notes",
        edition_id="edition:rl2-3-notes-2019",
        role="interpretation",
        via="none",
        title="Erläuternde Bemerkungen zu OIB-Richtlinie 2.3",
        designation="OIB-Richtlinie 2.3 - Erläuterungen",
    ),
    EditionUse(
        work_id="work:rl6-guide",
        edition_id="edition:rl6-guide-2019",
        role="interpretation",
        via="none",
        title="Energietechnisches Verhalten von Gebäuden",
    ),
)
SPECIAL_FIRST = [_hit("high building rule", HIGH), _hit("binding rule", RULE_OLD)]


def _scoped_order(query: str) -> list[str]:
    return [hit.name for hit in binding_editions_first(SPECIAL_FIRST, query)]


def test_a_special_part_nothing_puts_the_building_in_goes_behind_the_general_one():
    _site(*SCOPED_SITE)
    assert _scoped_order("Fluchtweglänge Gebäudeklasse 4") == ["binding rule", "high building rule"]
    assert _scoped_order("Wie lang darf ein Fluchtweg in einem Gebäude sein?") == ["binding rule", "high building rule"]
    assert site_editions("Fluchtweglänge") == [RULE_OLD, "edition:rl2-3-notes-2019", "edition:rl6-guide-2019"]
    assert parts_out_of_scope("Fluchtweglänge") == [HIGH]


@pytest.mark.parametrize("query", ["Fluchtweglänge OIB-RL 2.3", "Fluchtweg bei einem Fluchtniveau über 22 m"])
def test_a_question_naming_the_special_part_keeps_it_first(query):
    _site(*SCOPED_SITE)
    assert _scoped_order(query) == ["high building rule", "binding rule"]
    assert HIGH in site_editions(query)
    assert parts_out_of_scope(query) == []


@pytest.mark.parametrize("query", ["Fluchtweglänge Hochhaus", "Wie lang darf ein Fluchtweg in einem Hochhaus sein?"])
def test_a_question_naming_the_part_by_its_scope_word_keeps_its_place(query):
    _site(SCOPED_SITE[0], replace(SCOPED_SITE[1], scope_terms=("Hochhaus",)), *SCOPED_SITE[2:])
    assert _scoped_order(query) == ["high building rule", "binding rule"]
    assert parts_out_of_scope(query) == []
    assert HIGH in site_editions(query)


def test_a_special_part_whose_scope_the_building_settles_keeps_its_place():
    _site(*(replace(use, scope_unsettled=False) for use in SCOPED_SITE))
    assert _scoped_order("Fluchtweglänge") == ["high building rule", "binding rule"]


CROWDED = [
    _hit("high building rule", HIGH),
    _hit("second high building rule", HIGH),
    *(_hit(f"rule {n}", RULE_OLD) for n in range(1, 6)),
]


@pytest.mark.parametrize(("room", "place"), [(3, 2), (5, 4), (0, 5)])
def test_a_special_part_out_of_scope_keeps_its_best_passage_inside_the_room(room, place):
    _site(*SCOPED_SITE)
    names = [hit.name for hit in binding_editions_first(CROWDED, "Fluchtweglänge", room)]
    assert names.index("high building rule") == place
    assert names[-1] == "second high building rule"
    assert names[:2] == ["rule 1", "rule 2"]


def test_the_rerank_keeps_the_best_passage_of_each_part_out_of_scope_past_its_reach():
    _site(*SCOPED_SITE)
    ranked = [*CROWDED[2:], _hit("high building note", "edition:rl2-3-notes-2019"), *CROWDED[:2]]
    kept = [hit.name for hit in each_part_kept(ranked, 3, "Fluchtweglänge")]
    assert kept == ["rule 1", "rule 2", "rule 3", "high building rule"]
    assert [hit.name for hit in each_part_kept(ranked, 3, "Fluchtweglänge OIB-RL 2.3")] == kept[:3]


RULE_NOTES = EditionUse(
    work_id="work:rl2-notes",
    edition_id=NOTES_OLD,
    role="interpretation",
    via="none",
    title="Erläuternde Bemerkungen zu OIB-Richtlinie 2",
    designation="OIB-Richtlinie 2 - Erläuterungen",
    related_edition_id=RULE_OLD,
)
HIGH_NOTES = replace(
    RULE_NOTES, work_id="work:rl2-3-notes", edition_id="edition:rl2-3-notes-2019", related_edition_id=HIGH
)


def _at(name: str, edition: str, clause: str) -> SimpleNamespace:
    return SimpleNamespace(name=name, metadata={"knowledge_edition_id": edition, "clause_id": clause})


NOTES_FIRST = [
    _at("note on 5.1.1", NOTES_OLD, "5.1.1"),
    _at("note on the high building", "edition:rl2-3-notes-2019", "4.1.1"),
    _at("rule 5.1.5", RULE_OLD, "5.1.5"),
    _at("rule 5.1.1", RULE_OLD, "5.1.1"),
]


def _with_notes(query: str) -> list[str]:
    _site(*SCOPED_SITE[:2], RULE_NOTES, HIGH_NOTES)
    return [hit.name for hit in binding_editions_first(NOTES_FIRST, query)]


def test_the_binding_rule_comes_just_before_its_own_note_and_a_scoped_out_part_s_notes_follow_it():
    assert _with_notes("Fluchtweglänge GK 4") == [
        "rule 5.1.1",
        "note on 5.1.1",
        "rule 5.1.5",
        "note on the high building",
    ]


def test_a_question_asking_for_the_notes_keeps_them_first():
    assert _with_notes("Was sagen die Erläuterungen zur Fluchtweglänge?")[:2] == ["note on 5.1.1", "rule 5.1.5"]


def test_the_opening_clause_of_a_section_follows_the_first_clause_that_qualifies_it():
    _site(*SCOPED_SITE[:2], RULE_NOTES)
    ranked = [
        _at("rule 5.1.4", RULE_OLD, "5.1.4"),
        _at("rule 3.2", RULE_OLD, "3.2"),
        _at("rule 5.1.1", RULE_OLD, "5.1.1"),
    ]
    assert [hit.name for hit in binding_editions_first(ranked, "Fluchtweglänge")] == [
        "rule 5.1.4",
        "rule 5.1.1",
        "rule 3.2",
    ]


def test_a_note_brings_the_binding_rule_it_explains_and_the_opening_of_its_section():
    _site(*SCOPED_SITE[:2], RULE_NOTES, HIGH_NOTES)
    pool = [
        _at("note on 5.1.4", NOTES_OLD, "5.1.4"),
        _at("note on 5.1.5", NOTES_OLD, "5.1.5"),
        _at("rule 5.1.5", RULE_OLD, "5.1.5"),
        _at("note on the high building", "edition:rl2-3-notes-2019", "4.1.1"),
    ]
    assert rules_missing(pool, "Fluchtweglänge Gebäudeklasse 4") == {RULE_OLD: ["5.1.1", "5.1.4"]}
    assert rules_missing(pool, "Was sagen die Erläuterungen zur Fluchtweglänge?") == {}


def test_a_single_clause_brings_no_opening_and_a_pool_with_its_rules_fetches_nothing():
    _site(*SCOPED_SITE[:2], RULE_NOTES)
    alone = [_at("note on 5.1.4", NOTES_OLD, "5.1.4"), _at("rule 5.1.4", RULE_OLD, "5.1.4")]
    assert rules_missing(alone, "Fluchtweglänge") == {}


def test_a_note_on_a_whole_section_fetches_no_rule():
    _site(*SCOPED_SITE[:2], RULE_NOTES)
    assert rules_missing([_at("note on section 9", NOTES_OLD, "9")], "Geländer Kinder hochklettern") == {}


def test_notes_on_a_part_the_question_names_keep_their_place():
    assert _with_notes("Fluchtweglänge OIB-RL 2.3")[:3] == ["rule 5.1.1", "note on 5.1.1", "note on the high building"]


VIENNA = (
    EditionUse(
        "work:rl2", RULE_NEW, "binding", "territory", designation="OIB-Richtlinie 2", edition_label="Ausgabe Mai 2023"
    ),
    EditionUse(
        "work:rl2-notes",
        NOTES_NEW,
        "interpretation",
        "none",
        designation="OIB-Richtlinie 2 - Erläuterungen",
        edition_label="Ausgabe Mai 2023",
    ),
    EditionUse(
        "work:rl2-notes",
        NOTES_OLD,
        "information",
        "none",
        designation="OIB-Richtlinie 2 - Erläuterungen",
        edition_label="Ausgabe April 2019",
    ),
    EditionUse(
        "work:rl1-notes",
        "edition:rl1-notes-2019",
        "information",
        "none",
        designation="OIB-Richtlinie 1 - Erläuterungen",
        edition_label="Ausgabe April 2019",
    ),
)
NAMED_RANKED = [
    _hit("notes 5.1.1 of 2023", NOTES_NEW),
    _hit("rule 5 of 2023", RULE_NEW),
    _hit("notes of RL 1, 2019", "edition:rl1-notes-2019"),
    _hit("notes 5.1.1 of 2019", NOTES_OLD),
]
NAMED_QUESTION = "OIB-Richtlinie 2 Erläuterungen Ausgabe April 2019 Fluchtweg"


def test_a_named_edition_of_a_named_work_goes_first():
    _site(*VIENNA)
    assert named_editions(NAMED_QUESTION) == [NOTES_OLD]
    assert [hit.name for hit in binding_editions_first(NAMED_RANKED, NAMED_QUESTION)][:2] == [
        "notes 5.1.1 of 2019",
        "notes 5.1.1 of 2023",
    ]


def test_a_year_alone_or_a_change_question_names_no_edition():
    _site(*VIENNA)
    assert named_editions("Fluchtweg 2019") == []
    assert named_editions("Was hat sich in OIB-Richtlinie 2 gegenüber 2019 geändert?") == []
    assert [hit.name for hit in binding_editions_first(NAMED_RANKED, "Fluchtweg OIB-Richtlinie 2")][0] == (
        "notes 5.1.1 of 2023"
    )


def test_a_measurement_and_a_year_name_no_work_and_so_no_edition():
    _site(*VIENNA)
    assert named_editions("Fluchtweg 2 m im Jahr 2019") == []
    assert named_editions("OIB-RL 2.1 Ausgabe 2019") == []
    assert [hit.name for hit in binding_editions_first(NAMED_RANKED, "Fluchtweg 2 m im Jahr 2019")][0] == (
        "notes 5.1.1 of 2023"
    )


def test_a_work_without_a_number_is_named_by_its_title():
    terms = EditionUse("work:terms", TERMS, "information", "none", title="Begriffsbestimmungen", edition_label="2023")
    _site(*VIENNA, terms)
    assert named_editions("Begriffsbestimmungen Ausgabe 2023 Aufenthaltsraum") == [TERMS]
    assert named_editions("Aufenthaltsraum 2023") == []


def test_two_works_without_a_number_named_in_one_question_are_both_kept():
    terms = EditionUse("work:terms", TERMS, "information", "none", title="Begriffsbestimmungen", edition_label="2023")
    norms = EditionUse(
        "work:norms", "edition:norms-2023", "information", "none", title="Zitierte Normen", edition_label="2023"
    )
    _site(*VIENNA, terms, norms)

    assert named_editions("Begriffsbestimmungen und Zitierte Normen Ausgabe 2023") == ["edition:norms-2023", TERMS]


def test_a_named_commentary_without_a_use_here_is_found_in_the_editions_in_reach_over_its_guideline():
    rule = {"designation": "OIB-Richtlinie 2", "title": "Brandschutz"}
    notes = {"designation": "OIB-Richtlinie 2 - Erläuterungen", "title": "Erläuternde Bemerkungen zu OIB-Richtlinie 2"}
    uses = (
        EditionUse("work:rl2", RULE_NEW, "binding", "territory", edition_label="Ausgabe Mai 2023", **rule),
        EditionUse("work:rl2", RULE_OLD, "information", "territory", edition_label="Ausgabe April 2019", **rule),
        EditionUse("work:rl2-notes", NOTES_NEW, "interpretation", "none", edition_label="Ausgabe Mai 2023", **notes),
    )
    held = (
        EditionBindings(RULE_OLD, "Ausgabe April 2019", **rule),
        EditionBindings(NOTES_OLD, "Ausgabe April 2019", interprets=RULE_OLD, **notes),
    )
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses, editions=held))

    assert named_editions(NAMED_QUESTION) == [NOTES_OLD]
    assert named_editions("Erläuterungen zur OIB-RL 2 von 2019 Fluchtweg") == [NOTES_OLD]
    assert named_editions("OIB-Richtlinie 2 Ausgabe April 2019 Fluchtweg") == [RULE_OLD]
    assert [hit.name for hit in binding_editions_first(NAMED_RANKED, NAMED_QUESTION)][0] == "notes 5.1.1 of 2019"

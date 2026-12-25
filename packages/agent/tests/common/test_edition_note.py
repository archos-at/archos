from __future__ import annotations

import pytest

from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.edition_notes import edition_note
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import UseRoute
from agent.common.knowledge_context import door_editions
from agent.common.knowledge_context import parse_knowledge_context
from agent.common.knowledge_context import set_turn_knowledge_context

OLD, NEW = "edition:code-4-2019", "edition:code-4-2023"


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _site(*uses: EditionUse, gate: str = "core", basis: str = "project", editions=()) -> None:
    set_turn_knowledge_context(
        KnowledgeContext(
            gate=gate,
            retrieval_countries=frozenset({"XA"}),
            uses=uses,
            site_basis=basis,
            site_places=("North", "Exland"),
            editions=editions,
        )
    )


def _binding(**overrides) -> EditionUse:
    fields = {
        "work_id": "work:code-4",
        "edition_id": NEW,
        "role": "binding",
        "via": "relation",
        "edition_label": "Edition May 2023",
        "corpus_files": ("code-4-2023.pdf",),
        "route": UseRoute(work_id="work:technical-ordinance", designation="TO"),
        "role_since": "2024-01-01",
    }
    return EditionUse(**{**fields, **overrides})


def test_the_binding_edition_says_so_and_through_which_act():
    _site(_binding())

    assert edition_note(NEW, "code-4-2023.pdf", base=True) == (
        "Edition May 2023: binding in North (this project's site) through TO since 2024-01-01"
    )


def test_another_edition_of_the_same_guideline_is_flagged():
    _site(_binding(), editions=EDITIONS)

    assert edition_note(OLD, "code-4-2019.pdf", base=True) == (
        "Edition April 2019: binding in no Land; not the edition that binds in North (this project's site)"
    )


def test_an_edition_no_law_binds_anywhere_gets_no_statement():
    _site(_binding(), editions=EDITIONS)

    assert edition_note("edition:commentary-2019", "commentary.pdf", base=True) is None


def test_without_a_project_the_note_names_the_place_and_claims_no_project_site():
    _site(_binding(), basis="office")

    assert edition_note(NEW, None, base=True) == (
        "Edition May 2023: binding in North (the office's default place, no project site is stated) "
        "through TO since 2024-01-01"
    )


def test_a_place_asked_about_by_name_is_neither_the_project_nor_the_office():
    _site(_binding(), basis="stated")

    assert edition_note(NEW, None, base=True) == "Edition May 2023: binding in North through TO since 2024-01-01"


def test_a_base_file_without_an_edition_id_is_matched_by_its_corpus_file():
    _site(_binding())

    assert edition_note(None, "code-4-2023.pdf", base=True).startswith("Edition May 2023: binding")
    assert edition_note(None, "code-4-2023.pdf", base=False) is None


def test_no_site_law_means_no_statement():
    assert edition_note(NEW, "code-4-2023.pdf", base=True) is None
    _site(_binding(), gate="site_unknown")
    assert edition_note(NEW, "code-4-2023.pdf", base=True) is None


def test_an_open_coverage_names_the_binding_edition_but_flags_no_other():
    _site(_binding(qualifier="uncurated"), gate="open")

    assert edition_note(NEW, None, base=True).endswith(", from a source not yet reviewed")
    assert edition_note(OLD, None, base=True) is None


EDITIONS = (
    EditionBindings(
        edition_id=NEW,
        label="Edition May 2023",
        bindings=tuple(EditionBinding(territory=name, work_id="work:bto", title="BTO") for name in ("North", "South")),
        corpus_files=("code-4-2023.pdf",),
    ),
    EditionBindings(edition_id=OLD, label="Edition April 2019", corpus_files=("code-4-2019.pdf",)),
)


def test_a_hit_names_its_edition_and_where_it_binds_on_the_day_beside_the_site_note():
    _site(_binding(), editions=EDITIONS)

    assert edition_note(NEW, "code-4-2023.pdf", base=True) == (
        "Edition May 2023: binding in North (this project's site) through TO since 2024-01-01; "
        "also binding in South through BTO"
    )


def test_a_site_unknown_turn_still_names_where_each_edition_binds():
    set_turn_knowledge_context(
        KnowledgeContext(gate="site_unknown", retrieval_countries=frozenset({"XA"}), editions=EDITIONS)
    )

    assert (
        edition_note(None, "code-4-2023.pdf", base=True)
        == "Edition May 2023: binding in North through BTO, South through BTO"
    )
    assert edition_note(None, "someone-elses.pdf", base=True) is None


def test_a_door_call_without_a_turn_reads_the_editions_it_was_handed():
    with door_editions(EDITIONS):
        assert (
            edition_note(None, "code-4-2023.pdf", base=True)
            == "Edition May 2023: binding in North through BTO, South through BTO"
        )
    assert edition_note(None, "code-4-2023.pdf", base=True) is None


def test_each_place_names_its_law_by_designation_or_else_by_title():
    named = EditionBindings(
        edition_id=NEW,
        label="Edition May 2023",
        bindings=(
            EditionBinding("North", "work:bto", "Building Technical Ordinance", designation="BTO"),
            EditionBinding("East", "work:eto", "East Technical Ordinance"),
        ),
        corpus_files=("code-4-2023.pdf",),
    )
    with door_editions((named,)):
        assert edition_note(None, "code-4-2023.pdf", base=True) == (
            "Edition May 2023: binding in North through BTO, East through East Technical Ordinance"
        )


def test_the_editions_are_read_from_the_wire():
    context = parse_knowledge_context(
        {
            "gate": {"state": "site_unknown", "leaves": []},
            "retrieval": {"countries": ["XA"]},
            "editions": [
                {
                    "editionId": NEW,
                    "label": " Edition May 2023 ",
                    "designation": "Code 4",
                    "title": "Escape",
                    "bindings": [
                        {
                            "territory": "North",
                            "workId": "work:bto",
                            "title": "Building Technical Ordinance",
                            "designation": "BTO",
                            "address": "§ 1 BTO",
                            "since": "2020-09-01",
                            "sourceUrl": "https://law.example/bto",
                        },
                        {"territory": "South", "workId": "", "title": "BTO"},
                        {
                            "territory": "West",
                            "workId": "work:w",
                            "title": "W",
                            "address": None,
                            "since": "soon",
                            "sourceUrl": "http://x",
                        },
                    ],
                    "corpusFiles": ["code-4-2023.pdf"],
                },
                {"editionId": "", "label": "nameless"},
            ],
        }
    )

    assert context.editions == (
        EditionBindings(
            edition_id=NEW,
            label="Edition May 2023",
            bindings=(
                EditionBinding(
                    "North",
                    "work:bto",
                    "Building Technical Ordinance",
                    "§ 1 BTO",
                    "2020-09-01",
                    "https://law.example/bto",
                    designation="BTO",
                ),
                EditionBinding("West", "work:w", "W"),
            ),
            corpus_files=("code-4-2023.pdf",),
            designation="Code 4",
            title="Escape",
        ),
    )


DATED = (
    EditionBindings(
        edition_id=NEW,
        label="Edition May 2023",
        bindings=(
            EditionBinding("North", "work:bto", "BTO", since="2024-01-01"),
            EditionBinding("South", "work:sto", "STO", since="2023-07-01"),
        ),
        corpus_files=("code-4-2023.pdf",),
    ),
    EditionBindings(edition_id=OLD, label="Edition April 2019", bindings=(EditionBinding("West", "work:wto", "WTO"),)),
    EditionBindings(edition_id="edition:notes-2023", label="Notes 2023", interprets=NEW),
    EditionBindings(edition_id="edition:notes-2019", label="Notes 2019", interprets=OLD),
)


def test_every_land_carries_the_day_its_law_binds_from():
    with door_editions(DATED):
        assert edition_note(NEW, None, base=True) == (
            "Edition May 2023: binding in North through BTO since 2024-01-01, South through STO since 2023-07-01"
        )


def test_a_commentary_is_the_interpretation_where_the_edition_it_explains_binds():
    with door_editions(DATED):
        assert edition_note("edition:notes-2023", None, base=True) == "Notes 2023: interpretation in North, South"
        assert edition_note("edition:notes-2019", None, base=True) == "Notes 2019: interpretation in West"


def test_a_commentary_on_an_edition_that_does_not_bind_at_the_site_says_so():
    _site(_binding(), editions=DATED)

    assert edition_note("edition:notes-2019", None, base=True) == (
        "Notes 2019: interpretation in West; not the interpretation in North (this project's site)"
    )


def test_the_interpretation_at_the_site_names_the_other_lands_it_also_explains():
    interpretation = _binding(
        edition_id="edition:notes-2023", edition_label="Notes 2023", role="interpretation", route=None, role_since=None
    )
    _site(interpretation, editions=DATED)

    assert edition_note("edition:notes-2023", None, base=True) == (
        "Notes 2023: interpretation in North (this project's site); also interpretation in South"
    )


def test_deviations_and_the_interpreted_edition_are_read_from_the_wire():
    context = parse_knowledge_context(
        {
            "gate": {"state": "site_unknown", "leaves": []},
            "retrieval": {"countries": ["XA"]},
            "editions": [
                {
                    "editionId": OLD,
                    "label": "Edition April 2019",
                    "bindings": [
                        {"territory": "West", "workId": "work:wto", "title": "WTO", "deviations": ["§ 11 Abs. 2 WTO"]}
                    ],
                },
                {"editionId": "edition:notes-2019", "label": "Notes 2019", "interprets": OLD},
            ],
        }
    )

    assert context.editions[0].bindings[0].deviations == ("§ 11 Abs. 2 WTO",)
    assert context.editions[1].interprets == OLD

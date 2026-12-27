from __future__ import annotations

import inspect
from dataclasses import replace
from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search.binding_edition import searched_editions
from knowledge_layer.search.binding_edition import with_relevance
from knowledge_layer.search.edition_changes import only_change_documents
from knowledge_layer.search.edition_changes import reads_changes
from knowledge_layer.search.explained_rules import LEADING_HITS
from knowledge_layer.search.explained_rules import with_explained_rules
from knowledge_layer.search.folder_channel import folder_lines
from knowledge_layer.search.scope import base_collection_filters
from knowledge_layer.vector_store.folders import FolderHit

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


@pytest.fixture(autouse=True)
def _no_turn():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def test_change_documents_are_selected_by_explicit_argument_only():
    assert reads_changes(doc_class="oib_amendment")
    assert not reads_changes(doc_class="oib_guideline")
    assert reads_changes(file_name="aenderungen_oib-rl_2_ausgabe_mai_2023.pdf")
    assert not reads_changes(file_name="oib-rl_2_ausgabe_mai_2023.pdf")
    assert "query" not in inspect.signature(reads_changes).parameters
    with pytest.raises(TypeError):
        reads_changes("Was hat sich 2023 geändert?")  # type: ignore[call-arg]
    assert only_change_documents(["aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"])
    assert not only_change_documents(["oib-rl_2_ausgabe_mai_2023.pdf"])


def test_unasked_searches_exclude_change_documents_and_explicit_ones_include_them():
    excluded = base_collection_filters(None)
    from knowledge_layer.search.edition_changes import stored_change_classes

    assert {"doc_class": {"$nin": stored_change_classes()}} in excluded["$and"]
    included = base_collection_filters(None, changes=True)
    assert included == {"chunking": {"$ne": "page"}}


def test_binding_editions_come_from_signed_context_and_put_binding_passages_first():
    uses = (
        EditionUse(work_id="work:rl2", edition_id="edition:rl2-2023", role="binding", via="territory"),
        EditionUse(
            work_id="work:rl2-notes",
            edition_id="edition:rl2-notes-2023",
            role="interpretation",
            via="none",
            related_edition_id="edition:rl2-2023",
        ),
        EditionUse(
            work_id="work:rl2-3",
            edition_id="edition:rl2-3-2023",
            role="binding",
            via="territory",
            scope_unsettled=True,
        ),
    )
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses))
    assert searched_editions() == ["edition:rl2-2023", "edition:rl2-3-2023", "edition:rl2-notes-2023"]

    def hit(name: str, edition: str | None) -> SimpleNamespace:
        return SimpleNamespace(name=name, metadata={"knowledge_edition_id": edition} if edition else {})

    ranked = [
        hit("guidance", "edition:rl2-2019"),
        hit("binding", "edition:rl2-2023"),
        hit("project", None),
        hit("notes", "edition:rl2-notes-2023"),
    ]
    assert [item.name for item in binding_editions_first(ranked)] == ["binding", "notes", "guidance", "project"]
    set_turn_knowledge_context(None)
    assert [item.name for item in binding_editions_first(ranked)] == [item.name for item in ranked]


def _open_scope_uses() -> tuple[EditionUse, ...]:
    def rule(number: str, **extra) -> EditionUse:
        return EditionUse(
            work_id=f"work:rl{number}", edition_id=f"edition:rl{number}", role="binding", via="territory", **extra
        )

    def notes(number: str) -> EditionUse:
        return EditionUse(
            work_id=f"work:rl{number}-notes",
            edition_id=f"edition:rl{number}-notes",
            role="interpretation",
            via="none",
            related_edition_id=f"edition:rl{number}",
        )

    return rule("2"), notes("2"), rule("2-3", scope_unsettled=True), notes("2-3")


def _passages(*named: str) -> list[SimpleNamespace]:
    return [
        SimpleNamespace(name=name, metadata={"knowledge_edition_id": f"edition:{edition}", "clause_id": clause})
        for name in named
        for edition, clause in [name.split()]
    ]


def test_a_guideline_for_particular_buildings_and_its_commentary_stand_behind_the_general_rule():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    ranked = _passages("rl2-3 4.1.1", "rl2-3-notes 4.1.5", "rl2 5.1.1")
    assert [hit.name for hit in binding_editions_first(ranked)] == ["rl2 5.1.1", "rl2-3 4.1.1", "rl2-3-notes 4.1.5"]


def _scored(*rows: tuple[str, float, str]) -> list[SimpleNamespace]:
    hits = _passages(*(name for name, _, _ in rows))
    for hit, (_, score, text) in zip(hits, rows, strict=True):
        hit.content = text
        with_relevance(hit, score)
    return hits


def _led(*rows: tuple[str, float, str]) -> list[str]:
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    return [hit.name for hit in binding_editions_first(_scored(*rows))]


def test_a_general_rule_as_relevant_as_the_particular_one_leads_and_the_particular_one_follows():
    assert _led(("rl2-3 4.1.3", 0.985, ""), ("rl2 5.1.5", 0.984, ""), ("rl2-3 4.1.1", 0.98, "")) == [
        "rl2 5.1.5",
        "rl2-3 4.1.3",
        "rl2-3 4.1.1",
    ]


def test_a_particular_guideline_that_answers_clearly_better_keeps_the_lead():
    assert _led(("rl2-3 5.8.2", 0.99, ""), ("rl2 3.10.2", 0.56, "")) == ["rl2-3 5.8.2", "rl2 3.10.2"]


def test_the_rule_the_leading_passage_builds_on_stands_before_it():
    derived = ("rl2 5.1.5", 0.98, "Shared routes under 5.1.1 c) may run 25 m.")
    assert _led(derived, ("rl2 5.1.6", 0.97, ""), ("rl2 5.1.1", 0.95, "40 m.")) == [
        "rl2 5.1.1",
        "rl2 5.1.5",
        "rl2 5.1.6",
    ]
    assert _led(derived, ("rl2 5.1.1", 0.90, "40 m.")) == ["rl2 5.1.5", "rl2 5.1.1"], "far less relevant"
    assert _led(derived, ("rl2 5.1.1", 0.95, "See 5.1.5.")) == ["rl2 5.1.5", "rl2 5.1.1"], "each cites the other"
    longer = ("rl2 5.1.5", 0.98, "Under 5.1.12 and 15.1.1.")
    assert _led(longer, ("rl2 5.1.1", 0.95, "40 m.")) == ["rl2 5.1.5", "rl2 5.1.1"], "another number"


def test_a_commentary_the_leading_passage_cites_is_no_rule_to_put_before_it():
    leader = ("rl2-notes 7.1.7", 0.98, "As explained on 5.1.4.")
    assert _led(leader, ("rl2 7.1.2", 0.97, ""), ("rl2-notes 5.1.4", 0.96, "")) == [
        "rl2-notes 7.1.7",
        "rl2 7.1.2",
        "rl2-notes 5.1.4",
    ]


def test_a_commentary_on_a_guideline_the_site_does_not_name_is_no_rule_either():
    uses = tuple(use for use in _open_scope_uses() if use.edition_id != "edition:rl2")
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses))
    ranked = _scored(("rl2-notes 7.1.7", 0.98, "As explained on 5.1.4."), ("rl2-notes 5.1.4", 0.96, ""))
    assert binding_editions_first(ranked) == ranked


def test_a_guideline_of_open_scope_is_still_searched_for():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    assert searched_editions() == ["edition:rl2", "edition:rl2-3", "edition:rl2-3-notes", "edition:rl2-notes"]


def test_records_without_a_scope_leave_the_order_to_the_relevance():
    uses = tuple(replace(use, scope_unsettled=False) for use in _open_scope_uses())
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses))
    ranked = _scored(("rl2-3 4.1.3", 0.985, ""), ("rl2 5.1.5", 0.984, ""))
    assert binding_editions_first(ranked) == ranked


def test_a_commentary_stands_behind_the_point_it_explains():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    ranked = _passages("rl2-notes 5.1.5", "rl2-notes 5.1.1", "rl2 7.8.12", "rl2-notes 5.1.1", "rl2 5.1.1")
    assert [hit.name for hit in binding_editions_first(ranked)] == [
        "rl2-notes 5.1.5",
        "rl2 5.1.1",
        "rl2-notes 5.1.1",
        "rl2 7.8.12",
        "rl2-notes 5.1.1",
    ]


def test_two_passages_of_one_rule_keep_the_places_the_search_gave_them():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    ranked = _passages("rl2 5.1.1", "rl2 7.8.12", "rl2 5.1.1")
    assert binding_editions_first(ranked) == ranked


class _StoredRules:
    def __init__(self, *stored: str, broken: bool = False) -> None:
        self.stored, self.broken, self.asked = stored, broken, []

    async def fetch(self, collection_name, filters, limit, order_by=None):
        if self.broken:
            raise ConnectionError("no store")
        edition, clauses = filters["$and"][0]["knowledge_edition_id"]["$eq"], filters["$and"][1]["clause_id"]["$in"]
        self.asked.append((collection_name, edition, clauses))
        wanted = [
            name for name in self.stored if f"edition:{name.split()[0]}" == edition and name.split()[1] in clauses
        ]
        return _hits(*wanted)[: limit or None]


def _hits(*named: str) -> list[Chunk]:
    return [
        Chunk(
            chunk_id=f"{name} {place}",
            content=name,
            score=1 - place / 100,
            file_name=f"{name.split()[0]}.pdf",
            display_citation=name,
            content_type=ContentType.TEXT,
            metadata={
                "knowledge_edition_id": f"edition:{name.split()[0]}",
                "clause_id": name.split()[1],
                "collection": "law",
            },
        )
        for place, name in enumerate(named)
    ]


async def test_a_commentary_found_without_its_rule_brings_the_rule_with_it():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    store = _StoredRules("rl2 5.1.1", "rl2 5.1.1", "rl2 9.9", "rl2-3 4.1.5")
    found = _hits("rl2-notes 5.1.1", "rl2 7.8.12", "rl2-notes 7.8.12", "rl2-3-notes 4.1.5")
    shown = await with_explained_rules(store, found)
    assert [hit.content for hit in shown] == [
        "rl2 5.1.1",
        "rl2-notes 5.1.1",
        "rl2 7.8.12",
        "rl2-notes 7.8.12",
        "rl2-3 4.1.5",
        "rl2-3-notes 4.1.5",
    ]
    assert shown[0].score == found[0].score
    assert store.asked == [("law", "edition:rl2", ["5.1.1"]), ("law", "edition:rl2-3", ["4.1.5"])]


async def test_a_commentary_on_a_guideline_that_does_not_apply_here_brings_no_rule():
    uses = tuple(use for use in _open_scope_uses() if use.edition_id != "edition:rl2-3")
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses))
    store, found = _StoredRules("rl2-3 4.1.5"), _hits("rl2-3-notes 4.1.5")
    assert await with_explained_rules(store, found) == found
    assert store.asked == []


async def test_only_the_leading_commentary_brings_its_rule():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    store = _StoredRules("rl2 5.1.1")
    found = _hits(*(f"rl2 {number}" for number in range(LEADING_HITS)), "rl2-notes 5.1.1")
    assert await with_explained_rules(store, found) == found
    assert store.asked == []


async def test_a_store_that_does_not_answer_leaves_the_hits_as_they_were():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=_open_scope_uses()))
    found = _hits("rl2-notes 5.1.1", "rl2 7.8.12")
    assert await with_explained_rules(_StoredRules(broken=True), found) == found
    assert await with_explained_rules(object(), found) == found


def test_folder_hints_are_not_filtered_by_query_words():
    hits = [
        FolderHit("org_x", "Schnitte", "Schnitte zur Fassade.", "fresh", 0.4),
        FolderHit("org_x", "Brandschutz", "Nachweise nach OIB-Richtlinie 2.", "fresh", 0.3),
    ]
    text = folder_lines(hits, "Fluchtweg nach OIB-Richtlinie 2")
    assert 'folder "Schnitte"' in text and 'folder "Brandschutz"' in text

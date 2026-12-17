from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search import site_editions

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

from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search import cited_clauses
from knowledge_layer.search import each_part_kept
from knowledge_layer.search import kept_together
from knowledge_layer.search.note_rules import rules_of_notes

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

RULES, HIGH = "edition:rl2-2023", "edition:rl2-3-2023"
SITE = (
    EditionUse(work_id="work:rl2", edition_id=RULES, role="binding", via="territory", title="Brandschutz"),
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
BATTERY = "c) bis 100 kWh, wenn die Umhüllung den gleichen Feuerwiderstand wie unter Punkt 3.9.2 gefordert aufweist."


@pytest.fixture(autouse=True)
def _site():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=SITE))
    yield
    set_turn_knowledge_context(None)


def _at(name: str, clause: str, content: str = "Ein Satz.", edition: str = RULES) -> SimpleNamespace:
    metadata = {"knowledge_edition_id": edition, "clause_id": clause, "page_label": "10", "content_type": "text"}
    return SimpleNamespace(name=name, chunk_id=name, metadata=metadata, content=f"{clause} {content}")


def _names(chunks: list) -> list[str]:
    return [chunk.name for chunk in chunks]


@pytest.mark.parametrize(
    ("text", "cited"),
    [
        (BATTERY, ["3.9.2"]),
        ("hat den Anforderungen der Punkte 3.9.2 bis 3.9.4 zu entsprechen", ["3.9.2", "3.9.3", "3.9.4"]),
        ("Abweichend von Punkt 5.1.4 a) und 5.2.2 darf", ["5.1.4", "5.2.2"]),
        ("gemäß den Punkten 2.12.1 bis 2.12.40 sinngemäß", ["2.12.1", "2.12.40"]),
        ("Abweichend von Punkt 6.3 der Tabelle 5 sind", []),
        ("gemäß Punkt 3.1.7 der OIB-Richtlinie 4", []),
        ("nach OIB-Richtlinie 4, Punkt 2.3 ausgeführt", []),
        ("Gebäude mit 3.5 m Raumhöhe", []),
    ],
)
def test_a_clause_is_cited_by_its_number_in_the_same_document(text, cited):
    assert cited_clauses(text) == cited


def test_a_clause_a_hit_cites_stands_right_after_it_ahead_of_a_sibling():
    ranked = [_at("3.9.12", "3.9.12", BATTERY), _at("3.9.6", "3.9.6"), _at("3.9.10", "3.9.10"), _at("3.9.2", "3.9.2")]
    assert _names(binding_editions_first(ranked, "Batteriespeicher Keller")) == ["3.9.12", "3.9.2", "3.9.6", "3.9.10"]


def test_only_the_hits_read_in_text_bring_what_they_cite_forward():
    fillers = [_at(f"7.{number}.1", f"7.{number}.1") for number in range(1, 7)]
    ranked = [*fillers, _at("3.9.12", "3.9.12", BATTERY), _at("3.9.6", "3.9.6"), _at("3.9.2", "3.9.2")]
    assert _names(binding_editions_first(ranked, "Batteriespeicher"))[6:] == ["3.9.12", "3.9.6", "3.9.2"]


def test_a_hit_of_a_part_out_of_scope_brings_nothing_forward():
    ranked = [
        _at("high 3.9.12", "3.9.12", BATTERY, HIGH),
        _at("3.9.6", "3.9.6"),
        _at("high 3.9.2", "3.9.2", edition=HIGH),
    ]
    assert _names(binding_editions_first(ranked, "Batteriespeicher"))[:2] == ["3.9.6", "high 3.9.12"]


def test_the_rerank_cut_keeps_a_clause_a_hit_cites():
    ranked = [_at("3.9.12", "3.9.12", BATTERY), _at("3.9.6", "3.9.6"), _at("7.1.1", "7.1.1"), _at("3.9.2", "3.9.2")]
    assert _names(each_part_kept(ranked, 2, "Batteriespeicher")) == ["3.9.12", "3.9.6", "3.9.2"]


def test_the_cap_puts_back_a_cited_clause_right_after_the_hit_that_cites_it():
    capped = [_at("3.9.12", "3.9.12", BATTERY), _at("3.9.6", "3.9.6"), _at("3.9.10", "3.9.10")]
    ordered = [*capped, _at("3.9.2", "3.9.2")]
    assert _names(kept_together(capped, ordered, "Batteriespeicher")) == ["3.9.12", "3.9.2", "3.9.6"]


async def test_the_text_of_a_clause_a_hit_cites_is_fetched():
    asked = []

    async def fetch(**arguments):
        asked.append(arguments["filters"]["$and"][1]["clause_id"]["$eq"])
        return [_at("3.9.2", "3.9.2")] if asked[-1] == "3.9.2" else []

    pool = [_at("3.9.12", "3.9.12", BATTERY), _at("3.9.6", "3.9.6")]
    found = await rules_of_notes(SimpleNamespace(fetch=fetch), "base_corpus", None, pool, "Batteriespeicher")

    assert "3.9.2" in asked
    assert _names(found) == ["3.9.2"]

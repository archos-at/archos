from __future__ import annotations

import json

import pytest
from agent_testing.deep_turn import settle
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.core.answer_pipeline import finalize_answer
from agent.core.ledger import wire_sources

PASSAGE_A = "Brandabschnitte dürfen eine Nettogrundfläche von höchstens 1.200 m² aufweisen."
PASSAGE_B = "Die Luftschalldämmung zwischen Wohnungen muss mindestens 55 dB betragen."
INVENTED = "Brandabschnitte dürfen höchstens zwei Geschoße und 2.400 m² umfassen."
CHECK = (
    ":::check\n| Anforderung | Nachweis | Status | Fundstelle |\n|---|---|---|---|\n"
    "| Brandabschnitt ≤ 1.200 m² | 1.150 m² | erfüllt | [1] |\n:::"
)
PROSE = (
    "Höchstens **1.200 m²** je Brandabschnitt [1]; die Trennwand muss 55 dB dämmen [3]. "
    "Ein dritter Beleg [7] ist erfunden.\n\n"
    f"> „{PASSAGE_A}“ [1]\n\n> „{INVENTED}“ [1]\n\n{CHECK}\n\n"
    + "Die Bewertung folgt dem Brandschutzkonzept und dem Einreichplan, Geschoß für Geschoß. " * 6
    + "\n\n**Quellen:**\n- [1] rl2.pdf, p.3\n- [3] rl5.pdf, p.7\n- [7] erfunden.pdf, p.1"
)
VERDICT = {
    "value": "1.200 m²",
    "subject": "Größter Brandabschnitt",
    "reference": {"document": "OIB-Richtlinie 2", "section": "Punkt 3.1"},
}
CASES = {
    "ruling": (
        "verdict: 1.200 m² | Größter Brandabschnitt | OIB-Richtlinie 2, Punkt 3.1\n\n",
        {"verdict": VERDICT},
    ),
    "ruling, flat": (
        "topic: Größter Brandabschnitt\nverdict: 1.200 m²\n\n",
        {"topic": "Größter Brandabschnitt", "verdict": {"value": "1.200 m²", "subject": "Größter Brandabschnitt"}},
    ),
    "walkthrough": ("topic: Brandschutz und Schall\n\n", {"topic": "Brandschutz und Schall"}),
}


@pytest.fixture(autouse=True)
def card_registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


def _sources() -> SourceRegistry:
    registry = SourceRegistry()
    registry.add(SourceEntry(citation_key="rl2.pdf, p.3", title="OIB-RL 2", chunk_text=PASSAGE_A, clause="3.1"))
    registry.add(SourceEntry(citation_key="rl5.pdf, p.7", chunk_text=PASSAGE_B, source_type="knowledge_layer"))
    return registry


@pytest.mark.parametrize("case", sorted(CASES))
async def test_the_same_prose_settles_as_legacy_settled_it(case):
    header, fields = CASES[case]
    kind = case.split(",")[0]
    envelope = {"kind": kind, "answer": PROSE, **fields}
    legacy_message = AIMessage(content="```answer_json\n" + json.dumps(envelope, ensure_ascii=False) + "\n```")
    legacy = await finalize_answer([HumanMessage("?"), legacy_message], registry=_sources(), tools=[], repair=None)
    deep = await settle(header + PROSE, _sources())

    assert deep.kind == kind
    assert deep.content == legacy.content
    assert wire_sources(deep.final.cited) == wire_sources(legacy.cited)
    assert deep.final.quote_stamps == legacy.quote_stamps
    assert deep.final.answer_meta == legacy.answer_meta
    assert deep.final.removed_citations == legacy.removed_citations
    assert (deep.final.quotes_verified, deep.final.unverified_quote_count) == (False, 1)
    assert (deep.final.citation_grounded, deep.final.dialect_repairs) == (
        legacy.citation_grounded,
        legacy.dialect_repairs,
    )

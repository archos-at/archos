from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.read_passage import changed_here
from knowledge_layer.read_passage.models import PassageTarget
from knowledge_layer.read_passage.wording import compared

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

FIFTEEN = (
    "Türen im Verlauf von Fluchtwegen, auf die mehr als 15 Personen gleichzeitig angewiesen sind, müssen in "
    "Fluchtrichtung öffnend ausgeführt werden und jederzeit leicht geöffnet werden können."
)
FORTY = (
    "Türen im Verlauf von Fluchtwegen in Wohngebäuden, auf die nicht mehr als 40 Personen gleichzeitig angewiesen "
    "sind, müssen nicht in Fluchtrichtung öffnend ausgeführt werden."
)
BOTH_WAYS = (
    "Türen im Verlauf von Fluchtwegen, die für die Entfluchtung zweier benachbarter Brandabschnitte in beide "
    "Richtungen dienen, müssen nur in eine der beiden Fluchtrichtungen öffnend ausgeführt werden."
)
HOMES = (
    "Die Fluchtwege gemäß Punkt 3.1.1 dürfen bei Wohnungen\na) auf eine Länge von höchstens 25 m gemeinsam mit dem "
    "Fluchtweg gemäß Punkt 3.1.1, oder\nb) auf eine Länge von höchstens 15 m, gemessen ab der "
    "Wohnungseingangstüre, gemeinsam verlaufen (z.B. Stichgang)."
)
UNITS = (
    "Die Fluchtwege gemäß Punkt 3.1.1 dürfen bei Betriebseinheiten auf eine Länge von höchstens 25 m gemeinsam mit "
    "dem Fluchtweg gemäß Punkt 3.1.1 verlaufen (z.B. Stichgang)."
)
HEIGHT = (
    "Die lichte Durchgangshöhe von Treppen, gemessen an der Stufenvorderkante, sowie von Rampen und Gängen muss "
    "mindestens 2,10 m betragen."
)


def _edition(name: str, clauses: dict[str, str]) -> list[Chunk]:
    return [
        Chunk(
            chunk_id=f"{name}-{at}",
            content=f"{clause} {text}",
            score=0.5,
            file_name=name,
            page_number=1,
            display_citation=name,
            content_type=ContentType.TEXT,
            metadata={"clause_id": clause, "chunk_ordinal": at, "document_id": name},
        )
        for at, (clause, text) in enumerate(clauses.items())
    ]


def _doors() -> dict[str, list[str]]:
    old = _edition("old", {"2.8.4": FIFTEEN, "2.8.5": FORTY, "2.8.6": BOTH_WAYS})
    return compared(old, _edition("new", {"2.8.5": FIFTEEN, "2.8.6": FORTY, "2.8.7": BOTH_WAYS}))


def test_a_rule_moved_to_the_next_number_is_not_said_to_be_gone():
    found = _doors()

    assert found["2.8.5"] == [
        "was 2.8.4 in the edition before",
        "what 2.8.5 said in the edition before now stands in 2.8.6",
    ]
    assert found["2.8.6"] == [
        "was 2.8.5 in the edition before",
        "what 2.8.6 said in the edition before now stands in 2.8.7",
    ]
    assert not [line for lines in found.values() for line in lines if line.startswith("no longer says")]


def test_a_clause_that_took_over_a_number_is_compared_with_the_clause_it_was():
    old = _edition("old", {"3.1.2": HOMES, "3.1.3": UNITS})
    new = _edition("new", {"3.1.2": UNITS})

    assert compared(old, new) == {"3.1.2": ["was 3.1.3 in the edition before"]}


def test_a_sentence_given_its_own_number_is_said_to_stand_there():
    old = _edition("old", {"2.5": f"Durchgangshöhe von Treppen, Rampen und Gängen\n{HEIGHT}"})
    new = _edition(
        "new",
        {"2.4.8": HEIGHT, "2.5": "Zulässige Einengungen der Durchgangsbreiten und Durchgangshöhen von Gängen"},
    )

    assert compared(old, new) == {
        "2.4.8": ["was 2.5 in the edition before"],
        "2.5": ["what 2.5 said in the edition before now stands in 2.4.8"],
    }


def test_a_renamed_term_is_named_and_the_requirement_kept():
    old = _edition("old", {"5.2.3": "Konstruktionen unter der Rohdecke müssen B-s1, d0 entsprechen."})
    new = _edition("new", {"5.2.3": "Deckenbekleidungen müssen B-s1, d0 entsprechen."})

    assert compared(old, new) == {
        "5.2.3": [
            '"Konstruktionen unter der Rohdecke" → "Deckenbekleidungen" '
            '("5.2.3 Deckenbekleidungen müssen B-s1, d0 entsprechen")'
        ]
    }


def test_a_sentence_moved_into_another_clause_is_said_to_stand_there():
    kept = "Die Lagerbehälter sind durch geeignete Maßnahmen gegen gefahrbringende Erwärmung zu schützen."
    moved = "Die Aufstellung ist nur in einem Heizraum mit einer Nennwärmeleistung von höchstens 50 kW zulässig."
    old = _edition(
        "old", {"3.9.7": f"{kept} {moved}", "3.9.8": "Für Heizräume gelten die Anforderungen der Tabelle 1."}
    )
    new = _edition("new", {"3.9.7": kept, "3.9.8": f"Für Heizräume gelten die Anforderungen der Tabelle 1. {moved}"})

    assert compared(old, new)["3.9.7"] == [f'"{moved[:-1]}" now stands in 3.9.8']


def test_a_sentence_that_already_stood_elsewhere_is_not_said_to_have_moved_there():
    old = _edition("old", {"3.1.2": HOMES, "3.1.3": UNITS, "4.1.3": HOMES.replace("3.1.1", "4.1.1")})
    new = _edition("new", {"3.1.2": UNITS, "4.1.3": HOMES.replace("3.1.1", "4.1.1")})

    assert not [line for lines in compared(old, new).values() for line in lines if "now stands in 4.1.3" in line]


async def test_a_clause_read_alone_is_compared_with_the_clause_it_was(monkeypatch):
    earlier = PassageTarget("base_corpus", "old", None, title="Ausgabe 2019")
    listed = PassageTarget("base_corpus", "new", None, title="Änderungen 2023")
    held = {"old": _edition("old", {"2.8.4": FIFTEEN, "2.8.5": FORTY}), "new": _edition("new", {"2.8.5": FIFTEEN})}

    async def fetch_all(targets, _filters, _label, _limit):
        return SimpleNamespace(chunks=held[targets[0].file_name], failures=[])

    monkeypatch.setattr(changed_here, "_fetch_all", fetch_all)
    marked = await changed_here._marked(listed, "2.8.5", 1, earlier)

    assert marked is not None
    assert marked.compared == ("was 2.8.4 in the edition before",)

from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.read_passage import changed_here
from knowledge_layer.read_passage.models import PassageTarget
from knowledge_layer.read_passage.moved_text import compared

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


def test_a_clause_that_took_over_a_number_is_compared_with_the_clause_it_was_and_the_text_it_held_is_gone():
    old = _edition("old", {"3.1.2": HOMES, "3.1.3": UNITS})
    new = _edition("new", {"3.1.2": UNITS})

    assert compared(old, new) == {
        "3.1.2": [
            "was 3.1.3 in the edition before",
            'no longer says "3.1.2 Die Fluchtwege gemäß Punkt 3.1.1 dürfen bei Wohnungen"',
            'no longer says "a) auf eine Länge von höchstens 25 m gemeinsam mit dem Fluchtweg gemäß Punkt 3.1.1, oder"',
            'no longer says "b) auf eine Länge von höchstens 15 m, gemessen ab der Wohnungseingangstüre, gemeinsam '
            'verlaufen (z.B"',
        ]
    }


def test_a_sentence_given_its_own_number_is_said_to_stand_there():
    old = _edition("old", {"2.5": f"Durchgangshöhe von Treppen, Rampen und Gängen\n{HEIGHT}"})
    new = _edition(
        "new",
        {"2.4.8": HEIGHT, "2.5": "Zulässige Einengungen der Durchgangsbreiten und Durchgangshöhen von Gängen"},
    )

    assert compared(old, new) == {
        "2.4.8": [
            "was 2.5 in the edition before",
            'drops "Durchgangshöhe von Treppen, Rampen und Gängen" at its start',
        ],
        "2.5": ["what 2.5 said in the edition before now stands, changed, in 2.4.8"],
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


def _reads(old: list[Chunk], new: list[Chunk]):
    async def fetch_all(targets, _filters, label, _limit):
        held = {"old": old, "new": new}[targets[0].file_name]
        clause = label.removeprefix("changes in ") if label.startswith("changes in ") else None
        return SimpleNamespace(chunks=[chunk for chunk in held if clause in (None, _clause(chunk))], failures=[])

    return fetch_all


def _clause(chunk: Chunk) -> str:
    return str(chunk.metadata["clause_id"])


async def _read_alone(monkeypatch, old: list[Chunk], new: list[Chunk], clause: str) -> tuple[str, ...]:
    earlier = PassageTarget("base_corpus", "old", None, title="Ausgabe 2019")
    listed = PassageTarget("base_corpus", "new", None, title="Änderungen 2023")
    monkeypatch.setattr(changed_here, "_fetch_all", _reads(old, new))
    marked = await changed_here._marked(listed, clause, 1, earlier)
    return marked.compared if marked is not None else ()


async def test_a_clause_read_alone_is_compared_with_the_clause_it_was(monkeypatch):
    old = _edition("old", {"2.8.4": FIFTEEN, "2.8.5": FORTY})
    new = _edition("new", {"2.8.5": FIFTEEN, "2.8.6": FORTY})

    assert await _read_alone(monkeypatch, old, new, "2.8.5") == (
        "was 2.8.4 in the edition before",
        "what 2.8.5 said in the edition before now stands in 2.8.6",
    )


async def test_a_clause_read_alone_is_paired_against_the_whole_new_edition(monkeypatch):
    rooms = (
        "Wände von Bettenbereichen zu Räumen anderer Nutzung (z.B. Küchen einschließlich zugehöriger Lagerräume, "
        "Speiseräume{}) sind als Trennwände auszuführen. Decken zwischen oberirdischen Geschoßen sind als Trenndecken "
        "auszuführen."
    )
    balconies = (
        " Bei Beherbergungsstätten mit nicht mehr als sechs oberirdischen Geschoßen gelten die Anforderungen "
        "hinsichtlich des Brandverhaltens an Geländerfüllungen von Balkonen und Loggien gemäß Tabelle 1a nicht."
    )
    hotels, hospitals = rooms.format(", Wellnessbereiche"), rooms.format("")
    old = _edition("old", {"7.3.3": hotels + balconies, "7.9.2": hospitals})
    new = _edition("new", {"7.3.3": hotels, "7.9.2": hospitals})

    assert await _read_alone(monkeypatch, old, new, "7.3.3") == (
        'no longer says "Bei Beherbergungsstätten mit nicht mehr als sechs oberirdischen Geschoßen gelten die '
        "Anforderungen hinsichtlich des Brandverhaltens an Geländerfüllungen von Balkonen und Loggien gemäß "
        'Tabelle 1a nicht"',
    )


def test_a_heading_split_in_two_is_not_said_to_have_moved():
    heading = "Zusätzliche Anforderungen an Garagen und Parkdecks für {} Kraftfahrzeuge"
    old = _edition("old", {"8": heading.format("flüssiggas- und wasserstoffbetriebene")})
    new = _edition("new", {"8": heading.format("flüssiggasbetriebene"), "9": heading.format("wasserstoffbetriebene")})

    assert not [line for lines in compared(old, new).values() for line in lines if "was 8" in line or "stands" in line]


def test_a_renumbered_clause_that_lost_a_word_says_so():
    negated = FORTY.replace("müssen nicht in", "müssen in")
    old = _edition("old", {"2.8.5": FORTY, "2.8.6": BOTH_WAYS})
    new = _edition("new", {"2.8.5": BOTH_WAYS, "2.8.6": negated})

    found = compared(old, new)

    assert found["2.8.6"] == [
        "was 2.8.5 in the edition before",
        'drops "nicht" after "… 40 Personen gleichzeitig angewiesen sind, müssen"',
        "what 2.8.6 said in the edition before now stands in 2.8.5",
    ]
    assert found["2.8.5"][1] == "what 2.8.5 said in the edition before now stands, changed, in 2.8.6"


def test_a_sentence_moved_with_its_meaning_changed_is_not_said_to_stand_there():
    other = "Türen in Fluchtwegen müssen jederzeit leicht geöffnet werden können."
    revolving = "Drehtüren sind als Fluchtwegtüren unzulässig."
    less = FORTY.replace("nicht mehr als", "weniger als")
    old = _edition("old", {"2.8.5": f"{other} {FORTY}", "2.8.9": revolving})
    new = _edition("new", {"2.8.5": other, "2.8.9": f"{revolving} {less}"})

    assert compared(old, new)["2.8.5"] == [f'no longer says "{FORTY[:-1]}"']


def test_a_deleted_sentence_is_not_paired_with_a_sentence_the_clause_already_had():
    rule = "Für Treppen gelten die Anforderungen der Tabelle 1."
    kept = "Abweichend davon ist für Gebäude mit höchstens drei Geschoßen ein Nachweis entbehrlich."
    gone = "Abweichend davon ist für Reihenhäuser der Gebäudeklasse 2 ein Nachweis entbehrlich."
    old = _edition("old", {"3.2.1": f"{rule} {gone} {kept}"})

    assert compared(old, _edition("new", {"3.2.1": f"{rule} {kept}"})) == {"3.2.1": [f'no longer says "{gone[:-1]}"']}


def test_a_deleted_sentence_is_not_paired_through_the_heading_above_it():
    heading = "Richtlinie 4 – Erläuterungen\n4 Schutz vor Absturzunfällen › 4.2 Anforderungen an Absturzsicherungen\n\n"
    was = "Es wurden Ausführungsbeispiele aufgenommen, bei denen ein Hochklettern jedenfalls erschwert ist."
    now = "Es wurde klargestellt, dass das Erschweren des Hochkletterns dem Schutz von Kindern dient."
    old = _edition("old", {"4.2.3": f"{heading}Zu Punkt 4.2.3\n{was}"})
    new = _edition("new", {"4.2.3": f"{heading}Zu Punkt 4.2.3\n{now}"})

    assert [line for line in compared(old, new).get("4.2.3", []) if "→" in line] == []


def test_a_deleted_sentence_is_not_hidden_by_a_like_sentence_elsewhere():
    old = _edition("old", {"2.7.1": "Die Türen sind barrierefrei auszuführen. Siehe dazu Anhang A, Abbildung 1."})
    new = _edition(
        "new",
        {"2.7.1": "Die Türen sind barrierefrei auszuführen.", "2.7.2": "Siehe dazu Anhang A, Abbildung 4."},
    )

    assert compared(old, new)["2.7.1"] == ['no longer says "Siehe dazu Anhang A, Abbildung 1"']


def test_a_one_word_clause_is_not_said_to_stand_where_the_word_appears():
    stairs = "Von jeder Stelle jedes Raumes muss in höchstens 40 m Gehweglänge ein Treppenhaus erreichbar sein."
    old = _edition("old", {"3.1": "Fluchtwege", "3.2": stairs, "5.4": "Rauchabzugseinrichtungen sind vorzusehen."})
    new = _edition("new", {"3.1": stairs, "5.4": "Rauchabzugseinrichtungen sind über Fluchtwege zu bedienen."})

    assert compared(old, new)["3.1"] == ["was 3.2 in the edition before"]


def test_a_value_equal_to_a_renumbered_chapter_is_still_named_as_changed():
    chapter = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge"
    distance = "Der Abstand muss mindestens {} m betragen, gemessen ab der Grundgrenze."
    old = _edition("old", {"5": chapter, "7.1": distance.format(5)})
    new = _edition("new", {"6": chapter, "7.2": distance.format(6)})

    assert compared(old, new)["7.2"] == [
        "was 7.1 in the edition before",
        '"5" → "6" after "… Der Abstand muss mindestens"',
    ]

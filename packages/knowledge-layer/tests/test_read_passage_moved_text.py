from __future__ import annotations

import asyncio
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


def _edition(name: str, clauses: dict[str, str], label: bool = True) -> list[Chunk]:
    return [
        Chunk(
            chunk_id=f"{name}-{at}",
            content=f"{clause} {text}" if label else text,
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


STAIRS = (
    "Bei Treppen darf die lichte Treppenlaufbreite die Mindestmaße der Tabelle 1 nicht unterschreiten. "
    "Diese Anforderungen gelten sinngemäß auch für Podeste und Rampen."
)
WIDTH = (
    "Bei Gängen und Treppen im Verlauf von Fluchtwegen für mehr als 120 Personen muss die lichte Breite für "
    "jeweils weitere angefangene zehn Personen um jeweils 10 cm erhöht werden."
)
DOORS = "Türen müssen jederzeit leicht geöffnet werden können."
GARAGES = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge"
FRESH = (
    "In Garagen mit mehr als 50 Stellplätzen ist eine automatische Brandmeldeanlage mit Weiterleitung an die "
    "Feuerwehr vorzusehen."
)
SIGNS = "Bei Gebäuden mit ≤ 3 oberirdischen Geschoßen sind Wände in EI 30 auszuführen und Decken in REI 30."
SLOPE = "Das Längsgefälle von Rampen im Verlauf von Fluchtwegen darf höchstens 10 % betragen."
VALUE = (
    "Bei Gebäuden mit nicht mehr als 5 oberirdischen Geschoßen gelten die Anforderungen der Tabelle 2 "
    "sinngemäß auch für Zubauten."
)


def _others(lists: dict[str, list[str]]) -> list[str]:
    return [line for lines in lists.values() for line in lines]


def test_symbols_are_compared_and_named():
    found = compared(_edition("old", {"4.2": SIGNS}), _edition("new", {"4.2": SIGNS.replace("≤", "≥")}))

    assert any('"≤" → "≥"' in line for line in found["4.2"])
    slope = compared(_edition("old", {"4.2": SLOPE}), _edition("new", {"4.2": SLOPE.replace("10 %", "10 ‰")}))
    assert any('"10 %" → "10 ‰"' in line for line in slope["4.2"])


def test_a_renumbered_clause_names_a_symbol_change():
    old = _edition("old", {"4.1": STAIRS, "4.2": SIGNS, "4.3": WIDTH})
    new = _edition("new", {"4.1": STAIRS, "4.3": SIGNS.replace("≤", "≥"), "4.4": WIDTH})
    found = compared(old, new)["4.3"]

    assert "was 4.2 in the edition before" in found
    assert any('"≤" → "≥"' in line for line in found)


def test_a_moved_sentence_with_a_changed_symbol_does_not_stand_elsewhere():
    old = _edition("old", {"4.1": f"{STAIRS} {SIGNS}", "4.5": GARAGES})
    new = _edition("new", {"4.1": STAIRS, "4.5": f"{GARAGES} {SIGNS.replace('≤', '≥')}"})
    found = compared(old, new)

    assert not [line for line in _others(found) if "now stands in 4.5" in line]
    assert any(line.startswith("no longer says") for line in found["4.1"])


def test_a_value_equal_to_a_renumbering_is_still_named_as_changed():
    changed = VALUE.replace("5 oberirdischen", "6 oberirdischen")
    old = _edition("old", {"4": STAIRS, "5": VALUE, "6": WIDTH})
    new = _edition("new", {"4": STAIRS, "5": FRESH, "6": changed, "7": WIDTH})
    found = compared(old, new)

    assert '"5" → "6"' in " ".join(found["6"])
    assert any("now stands, changed, in 6" in line for line in found["5"])


def test_a_clause_whose_number_now_holds_a_merged_heading_and_body_pairs_with_the_body():
    heading = "Anforderungen an wärmeübertragende Bauteile bei Einzelmaßnahmen an der Gebäudehülle"
    body = (
        "Bei der Renovierung eines Gebäudes oder Gebäudeteiles mittels Einzelmaßnahmen sowie bei der Erneuerung "
        "eines Bauteiles dürfen bei konditionierten Räumen maximale Wärmedurchgangskoeffizienten, die nach einer "
        "der beiden folgenden Methoden ermittelt werden, nicht überschritten werden. Vor der Erneuerung eines "
        "Bauteiles oder vor der größeren Renovierung eines Gebäudes oder Gebäudeteiles ist ein Sanierungskonzept "
        "zu erstellen, dessen Ziel die Erreichung der Anforderungen gemäß Punkt 4.3.1 für die größere Renovierung "
        "von Wohngebäuden bzw. Punkt 4.3.2 für die größere Renovierung von Nicht-Wohngebäuden ist. Auf ein "
        "derartiges Sanierungskonzept kann verzichtet werden, wenn die maximalen Wärmedurchgangskoeffizienten für "
        "Bauteile der thermischen Gebäudehülle um mindestens 18 % und ab 1.1.2021 um mindestens 24 % unterschritten "
        "werden. Bei Gefälledämmungen ist analog zu Punkt 4.4 vorzugehen."
    )
    changed = body.replace("18 % und ab 1.1.2021 um mindestens ", "").replace("analog zu", "gemäß")
    old = _edition("old", {"4.5": heading, "4.5.1": body})
    new = _edition("new", {"4.5": f"{heading}\n{changed}"})
    found = compared(old, new)

    assert found["4.5"][0] == "was 4.5.1 in the edition before"
    assert any('drops "18 % und ab 1.1.2021 um mindestens"' in line for line in found["4.5"])
    assert any('"analog zu" → "gemäß"' in line for line in found["4.5"])


def test_a_deleted_clause_under_a_reused_number_is_named_as_gone():
    old = _edition("old", {"3.1.1": STAIRS, "3.1.2": HOMES, "3.1.3": UNITS})
    new = _edition("new", {"3.1.1": STAIRS, "3.1.2": FRESH, "3.1.3": UNITS})
    found = compared(old, new)["3.1.2"]

    assert any(line.startswith("no longer says") and "Fluchtwege" in line for line in found)


def test_a_wholly_removed_clause_is_named_as_gone():
    old = _edition("old", {"3.1.1": STAIRS, "3.1.2": HOMES, "3.1.3": UNITS})
    new = _edition("new", {"3.1.1": STAIRS, "3.1.3": UNITS})
    found = compared(old, new)

    assert any(line.startswith("no longer says") and "Fluchtwege" in line for line in found["3.1.2"])
    assert "3.1.1" not in found
    assert "3.1.3" not in found


def test_an_unrelated_pair_does_not_flood_removed_clauses():
    old = _edition("old", {"4.1": STAIRS})
    new = _edition("new", {"9.1": FRESH})

    assert compared(old, new) == {}


def test_a_sentence_moved_out_of_a_renumbered_clause_is_said_to_stand_where_it_is():
    treppenhaus = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    old = _edition("old", {"4.2": f"{STAIRS} {DOORS} {WIDTH}", "4.4": treppenhaus})
    new = _edition("new", {"4.3": f"{STAIRS} {WIDTH}", "4.4": f"{treppenhaus} {DOORS}"})
    found = compared(old, new)

    assert found["4.3"] == [
        "was 4.2 in the edition before",
        f'"{DOORS[:-1]}" now stands in 4.4',
    ]


def test_pairing_is_cached_by_both_editions_and_not_stale():
    from knowledge_layer.read_passage import moved_text

    moved_text._paired_cached.cache_clear()
    old = _edition("old", {"2.8.4": FIFTEEN, "2.8.5": FORTY})
    new = _edition("new", {"2.8.5": FIFTEEN, "2.8.6": FORTY})
    first = compared(old, new)
    compared(old, [chunk for chunk in new if _clause(chunk) == "2.8.5"], edition=new)
    assert moved_text._paired_cached.cache_info().hits >= 1
    other = compared(old, _edition("new", {"2.8.5": FORTY, "2.8.6": FIFTEEN}))
    assert first["2.8.5"][0] == "was 2.8.4 in the edition before"
    assert "2.8.5" not in other
    assert moved_text._paired_cached.cache_info().misses >= 2


async def test_reading_many_clauses_fetches_each_whole_edition_once(monkeypatch):
    old = _edition("old", {"2.8.4": FIFTEEN, "2.8.5": FORTY, "2.8.6": BOTH_WAYS})
    new = _edition("new", {"2.8.5": FIFTEEN, "2.8.6": FORTY, "2.8.7": BOTH_WAYS})
    reads = _reads(old, new)
    whole = []

    async def counted(targets, filters, label, limit):
        if label.startswith("wording of "):
            whole.append((targets[0].file_name, label))
        return await reads(targets, filters, label, limit)

    monkeypatch.setattr(changed_here, "_fetch_all", counted)
    earlier = PassageTarget("base_corpus", "old", None, title="Ausgabe 2019")
    listed = PassageTarget("base_corpus", "new", None, title="Änderungen 2023")
    editions: dict = {}
    marked = await asyncio.gather(
        changed_here._marked(listed, "2.8.5", 1, earlier, editions),
        changed_here._marked(listed, "2.8.6", 1, earlier, editions),
    )
    assert all(item is not None for item in marked)
    assert len(whole) == 2


SIGN_BLOCKS = (
    "Bei Gebäuden mit ≤ 3 und < 5 oberirdischen Geschoßen sind Wände in EI 30 auszuführen und Decken in REI 30."
)
EMBED_B = (
    "Bei Treppen darf die lichte Treppenlaufbreite die Mindestmaße der Tabelle 1 nicht unterschreiten und die Breite "
    "der Gänge muss mindestens 1,20 m betragen."
)
EMBED_C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
EMBED_DOORS = "Türen müssen jederzeit leicht geöffnet werden können."
EMBED_TARGET = (
    "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude. Ferner gilt, dass "
    "Türen müssen jederzeit leicht geöffnet werden können und nicht blockiert werden dürfen."
)


def test_a_sign_added_or_dropped_in_a_same_number_clause_is_named():
    added = compared(_edition("old", {"4.2": STAIRS}), _edition("new", {"4.2": f"{STAIRS[:-1]} ≤ 3."}))
    dropped = compared(_edition("old", {"4.2": f"{STAIRS[:-1]} ≤ 3."}), _edition("new", {"4.2": STAIRS}))

    assert any('adds "≤"' in line for line in added["4.2"])
    assert any('drops "≤"' in line for line in dropped["4.2"])


def test_a_sign_replacement_block_with_different_lengths_names_both_sides():
    changed = SIGN_BLOCKS.replace("≤ 3 und < 5", "≥ 3")
    found = compared(_edition("old", {"4.2": SIGN_BLOCKS}), _edition("new", {"4.2": changed}))

    lines = _others(found)
    assert any('"≤" → "≥"' in line for line in lines)
    assert any('drops "<"' in line for line in lines)


def test_a_percentage_unit_added_or_dropped_in_a_same_number_clause_is_named():
    plain = "Das Längsgefälle von Rampen im Verlauf von Fluchtwegen darf höchstens 10 betragen."
    pct = plain.replace("10 betragen", "10 % betragen")
    dropped = compared(_edition("old", {"4.2": pct}), _edition("new", {"4.2": plain}))
    added = compared(_edition("old", {"4.2": plain}), _edition("new", {"4.2": pct}))

    assert any('drops "10 %"' in line for line in dropped["4.2"])
    assert any('adds "10 %"' in line for line in added["4.2"])


def test_a_sentence_embedded_word_for_word_in_another_clause_stands_there():
    old = _edition("old", {"4.1": STAIRS, "4.2": f"{EMBED_B} {EMBED_DOORS}", "4.4": GARAGES})
    new = _edition("new", {"4.1": STAIRS, "4.3": EMBED_B, "4.4": EMBED_TARGET})
    moved = compared(old, new)

    assert any(
        '"Türen müssen jederzeit leicht geöffnet werden können" now stands in 4.4' in line for line in moved["4.3"]
    )
    assert not [line for line in moved["4.3"] if line.startswith("drops") and "Türen" in line]


def test_a_deleted_sentence_embedded_word_for_word_in_a_new_clause_stands_there():
    old = _edition("old", {"3.1.1": STAIRS, "3.1.2": f"{EMBED_B} {EMBED_DOORS}", "3.1.3": EMBED_C})
    new = _edition("new", {"3.1.1": STAIRS, "3.1.3": EMBED_TARGET})
    found = compared(old, new)["3.1.2"]

    assert any('"Türen müssen jederzeit leicht geöffnet werden können" now stands in 3.1.3' in line for line in found)


def test_a_substantially_rewritten_clause_is_not_dumped_sentence_by_sentence():
    long_old = (
        "Bei Gebäuden mit mehr als drei oberirdischen Geschoßen sind Wände in EI 30 auszuführen und Decken in REI 30. "
        "Die Fluchtwege müssen in jedem Geschoß zu mindestens zwei voneinander entfernten Ausgängen führen. "
        "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden. "
        "Treppen müssen über die gesamte Länge der Fluchtwege mindestens 1,20 m breit sein."
    )
    long_new = (
        "Bei Gebäuden mit mehr als drei oberirdischen Geschoßen sind Wände in EI 60 auszuführen und Decken in REI 60. "
        "Die Fluchtwege müssen in jedem Geschoß zu mindestens zwei voneinander entfernten Ausgängen führen und "
        "ausreichend beleuchtet sein. "
        "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt und leicht erkennbar sein. "
        "Treppen müssen über die gesamte Länge der Fluchtwege mindestens 1,50 m breit sein."
    )
    found = compared(_edition("old", {"4.2": long_old}), _edition("new", {"4.2": long_new}))

    assert not [line for line in _others(found) if line.startswith("no longer says")]


def test_a_merged_heading_from_the_same_number_is_not_named_as_added():
    heading = "Anforderungen an wärmeübertragende Bauteile bei Einzelmaßnahmen an der Gebäudehülle"
    body = (
        "Bei der Renovierung eines Gebäudes oder Gebäudeteiles mittels Einzelmaßnahmen sowie bei der Erneuerung "
        "eines Bauteiles dürfen bei konditionierten Räumen maximale Wärmedurchgangskoeffizienten, die nach einer "
        "der beiden folgenden Methoden ermittelt werden, nicht überschritten werden. Vor der Erneuerung eines "
        "Bauteiles oder vor der größeren Renovierung eines Gebäudes oder Gebäudeteiles ist ein Sanierungskonzept "
        "zu erstellen, dessen Ziel die Erreichung der Anforderungen gemäß Punkt 4.3.1 für die größere Renovierung "
        "von Wohngebäuden bzw. Punkt 4.3.2 für die größere Renovierung von Nicht-Wohngebäuden ist. Auf ein "
        "derartiges Sanierungskonzept kann verzichtet werden, wenn die maximalen Wärmedurchgangskoeffizienten für "
        "Bauteile der thermischen Gebäudehülle um mindestens 18 % und ab 1.1.2021 um mindestens 24 % unterschritten "
        "werden."
    )
    changed = body.replace("18 % und ab 1.1.2021 um mindestens ", "")
    old = _edition("old", {"4.5": heading, "4.5.1": body})
    new = _edition("new", {"4.5": f"{heading}\n{changed}"})
    found = compared(old, new)["4.5"]

    assert found[0] == "was 4.5.1 in the edition before"
    assert not [line for line in found if line.startswith("adds")]


def test_a_genuine_insertion_is_not_hidden_by_the_same_word_in_the_old_heading():
    heading = "Anforderungen an leicht zu öffnende Türen und Tore"
    body_old = (
        "Bei der Renovierung eines Gebäudes oder Gebäudeteiles mittels Einzelmaßnahmen dürfen bei konditionierten "
        "Räumen maximale Wärmedurchgangskoeffizienten nicht überschritten werden. Vor der Erneuerung eines Bauteiles "
        "ist ein Sanierungskonzept zu erstellen, dessen Ziel die Erreichung der Anforderungen gemäß Punkt 4.3.1 ist. "
        "Türen müssen jederzeit geöffnet werden können."
    )
    body_new = body_old.replace("Türen müssen jederzeit geöffnet", "Türen müssen jederzeit leicht geöffnet")
    found = compared(
        _edition("old", {"4.5": heading, "4.5.1": body_old}), _edition("new", {"4.5": f"{heading}\n{body_new}"})
    )

    assert found["4.5"][0] == "was 4.5.1 in the edition before"
    assert any('adds "leicht"' in line for line in found["4.5"])
    assert not [line for line in found["4.5"] if line.startswith("adds") and "Anforderungen" in line]


def test_gone_sentences_are_capped_on_the_same_clause_path():
    kept = (
        "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden und leicht erkennbar "
        "sein sowie jederzeit geöffnet werden können."
    )
    old = (
        f"{kept} Bei Gebäuden mit mehr als drei oberirdischen Geschoßen sind Wände in EI 30 auszuführen und Decken in "
        "REI 30. Für Treppenhäuser gelten die Anforderungen der Tabelle 1 und der Tabelle 2. Für Rampen gilt ein "
        "Längsgefälle von höchstens 10 % und eine Breite von 1,20 m."
    )
    found = compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": kept}))

    assert len([line for line in _others(found) if line.startswith("no longer says")]) <= 1


def test_unrelated_fresh_text_overlapping_in_stopwords_still_names_a_removed_sentence():
    old = (
        "Bei Gebäuden mit mehr als drei oberirdischen Geschoßen sind Wände in EI 30 auszuführen und Decken in REI 30. "
        "Die Fluchtwege müssen in jedem Geschoß zu mindestens zwei voneinander entfernten Ausgängen führen. "
        "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden und leicht erkennbar sein."
    )
    new = (
        "Die Errichtung von Photovoltaikanlagen auf Dächern ist bei Gebäuden grundsätzlich zulässig. "
        "Die Anlagen müssen nach den anerkannten Regeln der Technik errichtet und betrieben werden. "
        "Die Statik ist durch einen befugten Ingenieur zu überprüfen und zu bestätigen."
    )
    found = compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": new}))

    assert any(line.startswith("no longer says") for line in found["4.2"])


def test_a_decimal_does_not_keep_a_dropped_percentage_unit():
    shared = "Fluchtwege müssen zu zwei voneinander entfernten Ausgängen führen."
    old = f"{shared} Für Rampen gilt ein Längsgefälle von höchstens 10 %."
    new = f"{shared} Bei Rampen im Freien ist ein Quergefälle bis 10,5 % einzuhalten."
    found = _others(compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": new})))

    assert not [line for line in found if 'drops "10 %"' in line]


def test_a_sentence_starting_with_a_quantity_is_not_stripped_before_matching():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    s10 = "10 % der Wandfläche müssen als Fensterfläche ausgebildet werden."
    s15 = "15 % der Wandfläche müssen als Fensterfläche ausgebildet werden."
    found = compared(
        _edition("old", {"4.1": f"{A} {s10}", "4.5": H}),
        _edition("new", {"4.1": A, "4.5": f"{H} {s15}"}),
    )

    assert not [line for line in _others(found) if "now stands in 4.5" in line]
    assert any(line.startswith("no longer says") and "10 %" in line for line in found["4.1"])


def test_a_table_cell_fragment_is_not_reported_as_a_moved_sentence():
    table = "| Erneuerbarer Anteil | ########## | Punkt 5.2.3 a, b oder c | entspricht |"
    old = _edition("old", {"3.1.1": STAIRS, "3.1.2": f"{EMBED_B}\n{table}", "3.1.3": EMBED_C})
    new = _edition(
        "new",
        {"3.1.1": STAIRS, "3.1.3": f"{EMBED_C} Punkt 5.2.3 a, b oder c ist zu beachten."},
    )
    found = _others(compared(old, new))

    assert not [line for line in found if "now stands in 3.1.3" and "Punkt 5.2.3" in line]


def test_sign_reporting_ignores_ocr_artifacts_but_names_comparison_signs():
    noisy = "L------ / / / / ~(::-//"
    artifact = compared(_edition("old", {"4.2": noisy}), _edition("new", {"4.2": f"{noisy} < 1"}))
    prose = compared(
        _edition("old", {"4.2": "Die Neigung beträgt 20 Grad und ist zu begrenzen."}),
        _edition("new", {"4.2": "Die Neigung ≤ 20 Grad und ist zu begrenzen."}),
    )

    assert not artifact
    assert any('adds "≤"' in line for line in prose["4.2"])


def test_leading_quantities_and_dates_are_not_clause_labels():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    cases = [
        (
            "2.5 % der Wandfläche müssen als Fensterfläche ausgebildet werden.",
            "2.8 % der Wandfläche müssen als Fensterfläche ausgebildet werden.",
        ),
        ("10 Personen müssen einen Ausgang erreichen.", "12 Personen müssen einen Ausgang erreichen."),
        ("1.1.2021 ist die Übergangsfrist beendet.", "1.1.2022 ist die Übergangsfrist beendet."),
        (
            "1.500 Personen müssen einen Ausgang erreichen.",
            "2.000 Personen müssen einen Ausgang erreichen.",
        ),
        (
            "2.5 Meter Breite müssen überall vorhanden sein.",
            "3.5 Meter Breite müssen überall vorhanden sein.",
        ),
        (
            "1.1.21 Die Übergangsfrist beginnt für alle Gebäude.",
            "1.1.22 Die Übergangsfrist beginnt für alle Gebäude.",
        ),
    ]
    for was, now in cases:
        found = compared(
            _edition("old", {"4.1": f"{A} {was}", "4.5": H}),
            _edition("new", {"4.1": A, "4.5": f"{H} {now}"}),
        )
        assert not [line for line in _others(found) if "now stands in 4.5" in line]
        assert any(line.startswith("no longer says") for line in found.get("4.1", []))


def test_an_overlap_below_a_fifth_still_names_one_gone_sentence():
    from knowledge_layer.read_passage.moved_text import compared as compare

    def token(prefix, at):
        return f"{prefix}{chr(97 + at // 26)}{chr(97 + at % 26)}"

    old_words = [token("alt", at) for at in range(60)]
    new_words = [*old_words[:10], *(token("neu", at) for at in range(50))]
    old = " ".join(f"{' '.join(old_words[at : at + 15])}." for at in range(0, 60, 15))
    new = " ".join(f"{' '.join(new_words[at : at + 15])}." for at in range(0, 60, 15))
    found = compare(_edition("old", {"4.2": old}), _edition("new", {"4.2": new}))

    assert len([line for line in _others(found) if line.startswith("no longer says")]) == 1


def test_a_table_cell_fragment_is_not_moved_but_a_prose_sentence_in_a_new_table_is():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {S} |"
    source = compared(
        _edition("old", {"4.1": f"{A}\n{table}", "4.5": C}), _edition("new", {"4.1": A, "4.5": f"{C} {S}"})
    )
    new_table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {S} |"
    target = compared(
        _edition("old", {"4.1": f"{A} {S}", "4.5": C}), _edition("new", {"4.1": A, "4.5": f"{C}\n{new_table}"})
    )

    assert not [line for line in _others(source) if "now stands in 4.5" in line]
    assert any(
        '"Türen müssen jederzeit leicht geöffnet werden können" now stands in 4.5' in line for line in target["4.1"]
    )


def test_a_short_real_sign_line_is_named_and_a_diagram_label_is_not():
    short = compared(_edition("old", {"4.2": "Tür < 90 cm"}), _edition("new", {"4.2": "Tür ≤ 90 cm"}))

    assert any('"<" → "≤"' in line for line in short["4.2"])
    for old_sign, new_sign in (
        ("~; /\\1 OKFFB < 12 m", "~; /\\1 OKFFB > 12 m"),
        ("OKFrB < 12 m", "OKFrB > 12 m"),
        ("Neigung < 60°", "Neigung ≤ 60°"),
        ("Bodenplatte < 12 m", "Bodenplatte > 12 m"),
    ):
        diagram = compared(_edition("old", {"4.2": old_sign}), _edition("new", {"4.2": new_sign}))
        assert diagram == {}


def test_a_number_is_not_kept_inside_an_alphanumeric_word():
    shared = "Fluchtwege müssen zu zwei voneinander entfernten Ausgängen führen."
    old = f"{shared} Für Rampen gilt ein Längsgefälle von höchstens 10 %."
    for tail in ("Bei Rampen im Freien ist die Klasse A10 maßgeblich.", "Bei Rampen im Freien gilt 10kg als zulässig."):
        found = _others(compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": f"{shared} {tail}"})))
        assert not [line for line in found if 'drops "10 %"' in line]


def test_a_standalone_number_keeps_its_clause_label_for_moved_sentences():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    S = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    found = compared(_edition("old", {"8": f"{S} {A}", "9": H}), _edition("new", {"8": A, "9": f"{H} {S}"}))

    assert any('"8 Zusätzliche Anforderungen' in line and "now stands in 9" in line for line in found["8"])


def test_a_sentence_split_across_table_cells_or_sentences_is_not_moved():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    split_table = "| Merkmal | Wert |\n| --- | --- |\n| Türen müssen | jederzeit leicht geöffnet | werden können |"
    table = compared(
        _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
        _edition("new", {"4.1": A, "4.5": f"{C}\n{split_table}"}),
    )
    sentences = compared(
        _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
        _edition("new", {"4.1": A, "4.5": f"{C} Türen müssen jederzeit. Leicht geöffnet werden können."}),
    )

    assert not [line for line in _others(table) if "now stands in 4.5" in line]
    assert not [line for line in _others(sentences) if "now stands in 4.5" in line]


def test_a_later_sentence_starting_with_the_clause_label_is_not_a_label():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    s42 = "4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden."
    s43 = "4.3 % der Wandfläche müssen als Fensterfläche ausgebildet werden."
    changed = compared(
        _edition("old", {"4.2": f"{A} {s42}"}),
        _edition("new", {"4.2": A, "4.3": f"{H} {s43}"}),
    )
    moved = compared(
        _edition("old", {"4.2": f"{A} {s42}"}),
        _edition("new", {"4.2": A, "4.3": f"{H} {s42}"}),
    )
    person_changed = compared(
        _edition("old", {"8": f"{A} 8 Personen müssen einen Ausgang erreichen."}),
        _edition("new", {"8": A, "9": f"{H} 9 Personen müssen einen Ausgang erreichen."}),
    )
    person_moved = compared(
        _edition("old", {"4.2": f"{A} 9 Personen müssen einen Ausgang erreichen."}),
        _edition("new", {"4.2": A, "9": f"{H} 9 Personen müssen einen Ausgang erreichen."}),
    )

    assert not [line for line in _others(changed) if "now stands in 4.3" in line]
    assert any('"4.2 % der Wandfläche' in line and "now stands in 4.3" in line for line in moved["4.2"])
    assert not [line for line in _others(person_changed) if "now stands in 9" in line]
    assert any('"9 Personen müssen einen Ausgang erreichen" now stands in 9' in line for line in person_moved["4.2"])


def test_a_first_sentence_without_a_label_equal_to_a_quantity_is_not_stripped():
    S = "8 Personen müssen einen Ausgang erreichen."
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    changed = compared(
        _edition("old", {"8": S}, label=False),
        _edition("new", {"8": "9 Personen müssen einen Ausgang erreichen."}, label=False),
    )
    moved = compared(
        _edition("old", {"4.2": f"{A} 4.2 Meter Breite müssen überall vorhanden sein."}, label=False),
        _edition("new", {"4.2": A, "4.3": "4.3 Meter Breite müssen überall vorhanden sein."}, label=False),
    )

    assert not [line for line in _others(changed) if '"8 Personen' in line and "now stands" in line]
    assert not [line for line in _others(moved) if "now stands in 4.3" in line]


def test_a_table_cell_keeps_sentence_boundaries():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    for cell in (
        "Türen müssen jederzeit. Leicht geöffnet werden können.",
        "Türen müssen jederzeit; leicht geöffnet werden können.",
    ):
        table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {cell} |"
        found = compared(
            _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
            _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
        )
        assert not [line for line in _others(found) if "now stands in 4.5" in line]
    whole = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | Erster Satz ist hier. {S} |"
    containing = compared(
        _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
        _edition("new", {"4.1": A, "4.5": f"{C}\n{whole}"}),
    )
    assert any("now stands in 4.5" in line for line in containing.get("4.1", []))


def test_short_real_sign_lines_with_a_single_letter_unit_are_named():
    for old_sign, new_sign in (
        ("Gangbreite < 1,20 m", "Gangbreite ≤ 1,20 m"),
        ("Tür < 2 m", "Tür ≤ 2 m"),
        ("Tür < 2,10 m", "Tür ≤ 2,10 m"),
        ("Höhe < 2,10 m", "Höhe ≤ 2,10 m"),
        ("Raumhöhe < 2,50 m", "Raumhöhe ≤ 2,50 m"),
    ):
        found = compared(_edition("old", {"4.2": old_sign}), _edition("new", {"4.2": new_sign}))
        assert any('"<" → "≤"' in line for line in found.get("4.2", []))


def test_quantities_with_abbreviated_units_are_not_clause_labels():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    for unit in ("m", "cm", "kg", "l", "m²"):
        old = f"8 {unit} Fluchtweg müssen überall vorhanden sein."
        found = compared(
            _edition("old", {"8": old}, label=False),
            _edition("new", {"8": A, "9": f"9 {unit} Fluchtweg müssen überall vorhanden sein."}, label=False),
        )
        assert not [line for line in _others(found) if f'"8 {unit} Fluchtweg' in line and "now stands in 9" in line]


def test_a_prefixed_label_before_digit_quote_or_paren_is_stripped_once():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    for label, text, shown in (
        (
            "4.2",
            "4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden.",
            '"4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden"',
        ),
        ("8", "8 Personen müssen einen Ausgang erreichen.", '"8 Personen müssen einen Ausgang erreichen"'),
        (
            "4.2",
            "(1) Türen müssen jederzeit leicht geöffnet werden können.",
            '"(1) Türen müssen jederzeit leicht geöffnet werden können"',
        ),
        (
            "4.2",
            "„Türen müssen jederzeit leicht geöffnet werden können.“",
            '"„Türen müssen jederzeit leicht geöffnet werden können.“"',
        ),
    ):
        target = "9" if label == "8" else "4.3"
        new = (
            _edition("new", {"8": A, "9": f"{H} {text}"})
            if label == "8"
            else _edition("new", {"4.2": A, "4.3": f"{H} {text}"})
        )
        old = compared(_edition("old", {label: text}), new)
        assert any(f"{shown} now stands in {target}" in line for line in _others(old))


def test_table_cell_punctuation_splits_without_following_space():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    for cell in (
        "Türen müssen jederzeit;leicht geöffnet werden können.",
        "Türen müssen jederzeit.Leicht geöffnet werden können.",
    ):
        table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {cell} |"
        found = compared(
            _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
            _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
        )
        assert not [line for line in _others(found) if "now stands in 4.5" in line]


def test_a_table_cell_bullet_separates_fragments():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    cell = "Türen müssen jederzeit • leicht geöffnet werden können."
    table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {cell} |"
    found = compared(
        _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
        _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
    )

    assert not [line for line in _others(found) if "now stands in 4.5" in line]


def test_a_renumbered_clause_with_a_leading_quantity_is_not_marked_changed():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    for text in (
        "8 Personen müssen einen Ausgang erreichen.",
        "8 m Fluchtweg müssen überall vorhanden sein.",
        "4.2 m Fluchtweg müssen überall vorhanden sein.",
    ):
        found = compared(_edition("old", {"4.2": text}), _edition("new", {"4.2": A, "4.3": text}))
        assert found["4.2"] == ["what 4.2 said in the edition before now stands in 4.3"]


def test_abbreviated_area_and_volume_units_are_not_clause_labels():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    for unit in ("m2", "m3", "cm2", "qm", "ml", "dm", "ha", "m²a", "m²K"):
        old = f"8 {unit} Fluchtweg müssen überall vorhanden sein."
        found = compared(
            _edition("old", {"8": old}),
            _edition("new", {"8": A, "9": f"{H} 9 {unit} Fluchtweg müssen überall vorhanden sein."}),
        )
        assert not [line for line in _others(found) if f'"8 {unit} Fluchtweg' in line and "now stands in 9" in line]


def test_a_table_cell_does_not_split_inside_ellipses_or_abbreviations():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    for sentence in (
        "Türen müssen...jederzeit leicht geöffnet werden können.",
        "Türen müssen z.B.jederzeit i.d.R.leicht geöffnet werden können.",
    ):
        table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {sentence} |"
        found = compared(
            _edition("old", {"4.1": f"{A} {sentence}", "4.5": C}),
            _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
        )
        assert any("now stands in 4.5" in line for line in found.get("4.1", []))


def test_old_prose_sentences_keep_abbreviations_ellipses_and_dates_whole():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    for sentence in (
        "Türen müssen z.B. jederzeit leicht geöffnet werden können.",
        "Türen müssen z.B. jederzeit i.d.R. leicht geöffnet werden können.",
        "Türen müssen ... jederzeit leicht geöffnet werden können.",
        "Türen müssen ab 1. 1. 2021 jederzeit leicht geöffnet werden können.",
        "Türen müssen ab 1. Januar 2021 jederzeit leicht geöffnet werden können.",
    ):
        table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {sentence} |"
        found = compared(
            _edition("old", {"4.1": f"{A} {sentence}", "4.5": C}),
            _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
        )
        assert any(f'"{sentence[:-1]}" now stands in 4.5' in line for line in found.get("4.1", []))


def test_superscript_and_trade_units_are_not_clause_labels_without_labels():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    for unit in (
        "cm²",
        "cm³",
        "mm²",
        "dm²",
        "km²",
        "mm3",
        "dm3",
        "Stk",
        "lfm",
        "W",
        "MWh",
        "m2a",
        "m3a",
        "M2A",
        "M3A",
        "N/mm²",
        "N/MM²",
    ):
        old = f"8 {unit} Fluchtweg müssen überall vorhanden sein."
        found = compared(
            _edition("old", {"8": old}, label=False),
            _edition("new", {"8": A, "9": f"{H} 9 {unit} Fluchtweg müssen überall vorhanden sein."}, label=False),
        )
        assert not [line for line in _others(found) if f'"8 {unit} Fluchtweg' in line and "now stands in 9" in line]


def test_table_cell_bullet_markers_split_fragments():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    C = "Zusätzliche Anforderungen an Garagen und Parkdecks für Kraftfahrzeuge gelten für alle Gebäude."
    S = "Türen müssen jederzeit leicht geöffnet werden können."
    for marker in ("–", "-", "▪"):
        cell = f"Türen müssen jederzeit {marker} leicht geöffnet werden können."
        table = f"| Merkmal | Wert |\n| --- | --- |\n| Hinweis | {cell} |"
        found = compared(
            _edition("old", {"4.1": f"{A} {S}", "4.5": C}),
            _edition("new", {"4.1": A, "4.5": f"{C}\n{table}"}),
        )
        assert not [line for line in _others(found) if "now stands in 4.5" in line]


def test_a_prefixed_label_before_guillemets_or_single_quotes_is_stripped_once():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    for text, shown in (
        (
            "«Türen müssen jederzeit leicht geöffnet werden können.»",
            '"«Türen müssen jederzeit leicht geöffnet werden können.»"',
        ),
        (
            "‚Türen müssen jederzeit leicht geöffnet werden können.‘",
            '"‚Türen müssen jederzeit leicht geöffnet werden können.‘"',
        ),
    ):
        found = compared(
            _edition("old", {"4.2": text}),
            _edition("new", {"4.2": A, "4.3": f"{H} {text}"}),
        )
        assert any(f"{shown} now stands in 4.3" in line for line in _others(found))


def test_a_deleted_sentence_beside_an_abbreviated_sentence_is_still_gone():
    old = (
        "Türen müssen jederzeit leicht geöffnet werden können. "
        "Fenster müssen z.B. aus Holz sein und leicht zu öffnen sein."
    )
    new = "Fenster müssen z.B. aus Holz sein und leicht zu öffnen sein."
    found = compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": new}))

    assert found["4.2"] == ['no longer says "4.2 Türen müssen jederzeit leicht geöffnet werden können"']


def test_deleted_sentences_with_abbreviations_ellipses_dates_and_bzw_stay_whole():
    kept = (
        "Türen müssen jederzeit leicht geöffnet werden können. Fenster müssen jederzeit leicht geöffnet werden können."
    )
    for deleted in (
        "Türen müssen z.B. aus Holz sein.",
        "Türen müssen ... aus Holz sein.",
        "Türen müssen ab 1. Januar 2021 aus Holz sein.",
        "Wird der Mindestabstand zur Nachbargrundstücks- bzw. Bauplatzgrenze unterschritten, ist die Wand auszuführen.",
        "Türen müssen gemäß lit. a) der Tabelle 1 aus Holz sein.",
        "Türen, Sitzflächen und Lehnen u. dgl. müssen aus Holz sein.",
        "Türen müssen u.dgl. aus Holz sein.",
        "Türen müssen einschl. der Zubehörteile aus Holz sein.",
        "Türen müssen bspw. in Garagen aus Holz sein.",
        "Türen müssen für mind. zwei Personen aus Holz sein.",
    ):
        old = (
            f"Türen müssen jederzeit leicht geöffnet werden können. {deleted} "
            "Fenster müssen jederzeit leicht geöffnet werden können."
        )
        found = compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": kept}))

        assert found["4.2"] == [f'no longer says "{deleted[:-1]}"']


def test_a_condition_dropped_after_an_abbreviation_is_named_as_dropped():
    old = (
        "Türen müssen z.B. bei Gebäuden mit mehr als 3 Geschoßen aus Holz sein. "
        "Fenster müssen jederzeit leicht geöffnet werden können."
    )
    new = "Türen müssen z.B. aus Holz sein. Fenster müssen jederzeit leicht geöffnet werden können."
    found = compared(_edition("old", {"4.2": old}), _edition("new", {"4.2": new}))

    assert found["4.2"] == ['drops "bei Gebäuden mit mehr als 3 Geschoßen" after "… 4.2 Türen müssen z.B"']


def test_a_renamed_compound_in_a_long_sentence_around_bzw_is_named():
    old = (
        "Für die Evakuierung sind mindestens zwei Evakuierungsabschnitte vorzusehen, wobei die Gehweglänge von den "
        "Türen der Bewohner/innen- bzw. Patient/innen-Zimmer zum benachbarten Evakuierungsabschnitt oder Treppenhaus "
        "bzw. Außentreppe maximal 20 m betragen darf."
    )
    new = (
        "Für die Evakuierung sind mindestens zwei Evakuierungsabschnitte vorzusehen, wobei die Gehweglänge von den "
        "Türen der Bewohner- bzw. Patientenzimmer zum benachbarten Evakuierungsabschnitt oder Treppenhaus bzw. "
        "Außentreppe maximal 20 m betragen darf."
    )
    found = compared(_edition("old", {"7.6.3": old}), _edition("new", {"7.6.3": new}))

    assert any('"Patient/innen-Zimmer" → "Patientenzimmer"' in line for line in found["7.6.3"])


def test_a_deleted_first_sentence_under_a_heading_with_bzw_is_named_gone():
    heading = (
        "OIB-Richtlinie 2 – Erläuterungen — Brandschutz\n"
        "3 Ausbreitung von Feuer und Rauch innerhalb des Bauwerkes › 3.6 Aufzüge\n\n"
        "Zu Punkt 3.6.1\n"
    )
    deleted = (
        "Punkt 3.6.1 regelt die erforderlichen Maßnahmen, um bei Aufzügen, die Brandabschnitte verbinden, eine "
        "Brandübertragung zu vermeiden. "
    )
    rest = (
        "Aufgrund der unterschiedlichen Ausführungen bzw. Maßnahmen wurde auf konkrete Anforderungen verzichtet, "
        "sodass flexible Ausführungen (z.B. Anforderungen an die Aufzugsschachttüren oder besondere bauliche "
        "Maßnahmen) möglich sind."
    )
    found = compared(_edition("old", {"3.6.1": heading + deleted + rest}), _edition("new", {"3.6.1": heading + rest}))

    assert len(found["3.6.1"]) == 1
    assert found["3.6.1"][0].startswith('no longer says "Punkt 3.6.1 regelt die erforderlichen Maßnahmen')
    assert "OIB-Richtlinie" not in found["3.6.1"][0]
    assert " › " not in found["3.6.1"][0]
    assert " → " not in found["3.6.1"][0]


def test_slash_compound_units_are_not_clause_labels_without_labels():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    for unit in (
        "m/s",
        "km/h",
        "kg/m³",
        "kWh/m²a",
        "MWh/a",
        "kW/m²",
        "m3/h",
        "l/s",
        "M/S",
        "KG/M³",
    ):
        old = f"8 {unit} Fluchtweg müssen überall vorhanden sein."
        found = compared(
            _edition("old", {"8": old}, label=False),
            _edition("new", {"8": A, "9": f"{H} 9 {unit} Fluchtweg müssen überall vorhanden sein."}, label=False),
        )
        assert not [line for line in _others(found) if f'"8 {unit} Fluchtweg' in line and "now stands in 9" in line]


def test_gone_cap_counts_soft_sentences_not_abbreviation_fragments():
    heading = (
        "OIB-Richtlinie 4 – Erläuterungen — Nutzungssicherheit und Barrierefreiheit\n"
        "3 Schutz vor Rutsch- und Stolperunfällen › 3.2 Treppen\n\n"
        "Zu Punkt 3.2.5\n"
    )
    old = heading + (
        "Hinsichtlich der Kennzeichnung von An- und Austrittstufen eines Treppenlaufes kann wie bisher z.B. die "
        "Differenz des Lichtreflexionsgrades LRV der beiden Oberflächen herangezogen werden. "
        "Die OIB-Richtlinien legen nunmehr Anforderungen zu Pflege- und Gesundheitseinrichtungen etc. fest. "
        "Die Ausnahme von der Anordnung eines taktilen Aufmerksamkeitsfeldes für diese Gebäudetypen ist durch die "
        "speziellen Erfordernisse der Nutzergruppen begründet."
    )
    new = heading + (
        "Hinsichtlich der kontrastierenden Kennzeichnung von An- und Austrittstufen eines Treppenlaufes kann wie "
        "bisher z.B. die Differenz des Lichtreflexionsgrades LRV der beiden Oberflächen herangezogen werden. "
        "In Pflege- und Gesundheitseinrichtungen kann auf ein taktiles Aufmerksamkeitsfeld vor abwärtsführenden "
        "Treppen verzichtet werden, um bei dieser speziellen Nutzergruppe das Risiko von Stolperunfällen zu "
        "verringern."
    )
    found = compared(_edition("old", {"3.2.5": old}), _edition("new", {"3.2.5": new}))

    assert found == {}


def test_a_clause_label_does_not_match_a_deleted_sentence_or_suppress_gone():
    first = (
        "4.2 Niedrigstenergiegebäude\nIn Umsetzung der Richtlinie 2010/31/EU ist ein "
        "Niedrigstenergiegebäude ein Gebäude, das die Anforderungen ab 1.1.2021 des „Nationalen Plans“ "
        "erfüllt."
    )
    deleted = (
        "Nach dem 31. Dezember 2020 müssen neue Gebäude Niedrigstenergiegebäude im Sinne des Artikels 2, "
        "Ziffer 2 der Richtlinie 2010/31/EU sein."
    )
    kept = (
        "Gebäude, für die in besonderen und begründeten Fällen eine Kosten-Nutzen-Analyse negativ "
        "ausfällt, sind ausgenommen."
    )
    found = compared(
        _edition("old", {"4.2": f"{first}\n{deleted}\n{kept}"}, label=False),
        _edition("new", {"4.2": f"{first}\n{kept}"}, label=False),
    )

    assert found["4.2"] == [f'no longer says "{deleted[:-1]}"']
    assert not [line for line in found["4.2"] if " → " in line]


def test_a_later_substantive_gone_sentence_is_not_displaced_by_the_heading_sentence():
    heading = (
        "OIB-Richtlinie 4 – Erläuterungen — Nutzungssicherheit und Barrierefreiheit\n"
        "2 Erschließung und Fluchtwege › 2.10 Stellplätze\n\n"
        "Zu Punkt 2.10.2\n"
    )
    editorial = "Die Bestimmung wurde sprachlich verbessert und inhaltlich präzisiert."
    kept1 = "Unter Zu- und Abfahrten werden die Fahrbahnen bis zu den Stellplätzen verstanden."
    kept2 = "Für die Abgrenzung sind die Beispiele der Richtlinie maßgebend."
    substantive = (
        "Zudem wurde zur Klarstellung ergänzt, dass dies auch für nicht überdachte Stellplätze mit einer "
        "Summe der Stellplatzflächen von mehr als 1.600 m² gilt."
    )
    found = compared(
        _edition("old", {"2.10.2": f"{heading}{editorial} {kept1} {kept2} {substantive}"}),
        _edition("new", {"2.10.2": f"{heading}{kept1} {kept2}"}),
    )

    assert found["2.10.2"] == [f'no longer says "{substantive[:-1]}"']


def test_displays_strip_a_breadcrumb_heading():
    from knowledge_layer.read_passage.moved_sentences import _display_sentence

    heading = (
        "OIB-Richtlinie 4 – Erläuterungen — Nutzungssicherheit und Barrierefreiheit\n"
        "2 Erschließung und Fluchtwege › 2.10 Stellplätze\n\n"
        "Zu Punkt 2.10.2\n"
    )
    sentence = "Türen müssen jederzeit leicht geöffnet werden können."
    assert _display_sentence(heading + sentence) == sentence
    assert _display_sentence(heading + sentence, "2.10.2") == sentence


def test_a_clause_label_or_heading_does_not_keep_a_dropped_percentage():
    A = "Türen im Verlauf von Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."
    H = "Für Treppenhäuser gelten die Anforderungen der Tabelle 1."
    s42 = "4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden."
    moved = compared(
        _edition("old", {"4.2": f"{A} {s42}"}),
        _edition("new", {"4.2": A, "4.3": f"{H} {s42}"}),
    )
    changed = compared(
        _edition("old", {"4.2": f"{A} {s42}"}),
        _edition("new", {"4.2": A, "4.3": f"{H} {s42.replace('4.2', '4.3')}"}),
    )

    assert moved["4.2"] == ['"4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden" now stands in 4.3']
    assert changed["4.2"] == ['no longer says "4.2 % der Wandfläche müssen als Fensterfläche ausgebildet werden"']
    heading = "OIB-Richtlinie 2 – Erläuterungen — Brandschutz\n3 Ausbreitung › 3.6 Aufzüge\n\nZu Punkt 4.2\n"
    old_h = heading + f"Türen müssen mit {s42} Fenster müssen jederzeit geöffnet werden können."
    new_h = heading + "Türen müssen jederzeit geöffnet werden können. Fenster müssen jederzeit geöffnet werden können."
    heading_kept = compared(
        _edition("old", {"4.2": old_h}),
        _edition("new", {"4.2": new_h}),
    )

    assert not [line for line in heading_kept["4.2"] if line.startswith('drops "4.2 %"')]
    assert any(line.startswith("no longer says") and "4.2 %" in line for line in heading_kept["4.2"])

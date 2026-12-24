import pytest

from cad_connector.change_stages import Tried
from cad_connector.property_catalogue import Property
from cad_connector.values_after import (
    MEASURED_SECONDS_PER_VALUE,
    SECONDS_FOR_VALUES,
    Computed,
    Read,
    Shown,
    ValuesAfter,
    change_between,
    elements_that_fit,
    says_the_same,
    shown_in,
)

WALL, WINDOW = "AAAAAAAA-0000-4000-8000-000000000001", "AAAAAAAA-0000-4000-8000-000000000002"
HEAD = Property("Öffnungen/Sturzhöhe", "11111111-0000-4000-8000-000000000001", "length", True, "Sturzhöhe", custom=True)
BEARING = Property(
    "Category_StructuralFunction", "22222222-0000-4000-8000-000000000002", "singleEnum", True, "Tragfunktion"
)


def would(old: str, new: str) -> dict:
    return {"success": True, "wouldChange": {"oldValue": old, "newValue": new}}


HEAD_BEFORE = Shown("2,300", "2,300")


def read(prop: Property = HEAD, guid: str = WINDOW, before: Shown = HEAD_BEFORE) -> Read:
    return Read(guid, prop, "2.3", before)


@pytest.mark.parametrize(
    ("before", "after", "change"),
    [
        (Shown("2,300", "2,300"), Shown("3,000", "2,300"), ("2,300", "3,000")),
        # Measured 2026-12-23 (Archicad 30, Tapir 3): wouldChange comes also unchanged; older ones may answer plainly.
        (Shown(), Shown("3,000", "2,300"), ("2,300", "3,000")),
        (Shown("2,300", "2,300"), Shown(), None),
        (Shown("2,300", "2,300"), Shown("2,300", "2,300"), None),
        (Shown(), Shown(), None),
    ],
)
def test_the_value_before_and_after_comes_from_what_archicad_showed(before, after, change):
    assert change_between(before, after) == change


def test_an_answer_without_a_change_shows_nothing():
    assert shown_in({"success": True}) == Shown()
    assert shown_in(would("0,90", "0,90")) == Shown("0,90", "0,90")


def test_the_rehearsal_answer_gives_the_values_archicad_computed():
    values = ValuesAfter((read(), read(BEARING, WALL, Shown("Tragendes Element", "Tragendes Element"))))
    answer = {"executionResults": [would("3,000", "2,300"), {"success": True}]}
    assert values.computed(answer) == [Computed(values.reads[0], "2,300", "3,000")]
    assert values.parameters["dryRun"] is True
    assert values.command["command"] == "SetPropertyValuesOfElements"


def test_an_answer_that_does_not_match_the_reads_gives_nothing():
    values = ValuesAfter((read(),))
    assert values.computed({"executionResults": []}) == []
    assert values.computed(None) == []


def enum(prop: Property, value: str, before: Shown, guid: str = WALL) -> Read:
    return Read(guid, prop, value, before)


def test_what_an_element_is_comes_from_archicads_own_choices():
    bearing = enum(BEARING, "Tragendes Element", Shown("Tragendes Element", "Tragendes Element"))
    values = ValuesAfter((read(), bearing))
    assert values.identities([WALL, WINDOW]) == {WALL: {BEARING.key: "Tragendes Element"}}
    assert values.identities([WINDOW]) == {}


REFERENCE = Property(
    "Wall_ReferenceLine", "33333333-0000-4000-8000-000000000003", "singleEnum", True, "Lage", name="Referenzlinie"
)


@pytest.mark.parametrize(
    "read_back",
    [
        enum(REFERENCE, "Zentriert", Shown("Außen", "Zentriert")),
        enum(REFERENCE, "", Shown(None, "Außen")),
        enum(REFERENCE, "Zentriert", Shown(None, "Außen")),
    ],
)
def test_a_value_the_two_reads_do_not_agree_on_is_not_told(read_back):
    assert ValuesAfter((read_back,)).identities([WALL]) == {}


def test_a_value_archicad_holds_under_two_keys_of_one_name_is_told_once():
    twin = Property(
        "Wall_ReferenceLineTwin",
        "44444444-0000-4000-8000-000000000004",
        "singleEnum",
        True,
        "Lage",
        name="Referenzlinie",
    )
    values = ValuesAfter(
        (enum(REFERENCE, "Zentriert", Shown("Zentriert", "Zentriert")), enum(twin, "Zentriert", Shown(None, None)))
    )
    assert values.identities([WALL]) == {WALL: {REFERENCE.key: "Zentriert"}}


def test_a_computed_value_came_true_when_the_model_shows_it_after_the_apply():
    computed = Computed(read(), "2,300", "3,000")
    assert computed.came_true(Shown("3,000", "2,300")) is True
    assert computed.came_true(Shown("2,300", "2,300")) is False
    assert computed.came_true(None) is None


@pytest.mark.parametrize(
    ("before", "after", "shown", "same"),
    [
        (2.3, 3.0, ("2,300", "3,000"), True),
        (0.9, 1.6, ("2,300", "3,000"), False),
        (2.3, 3.0, ("230 cm", "300 cm"), True),
        (2.3, 3.0, ("2300", "3000"), True),
        (2.3, 3.0004, ("2,300", "3,000"), True),
        (2.3, 3.002, ("2,300", "3,000"), False),
        ("2,300", "3,000", ("2,300", "3,000"), True),
        ("2,30", "3,00", ("2,300", "3,000"), False),
        (True, 3.0, ("2,300", "3,000"), False),
    ],
)
def test_an_asked_row_that_tells_the_same_value_is_not_shown_twice(before, after, shown, same):
    assert says_the_same(before, after, Computed(read(), *shown)) is same


def elevation(key: str) -> Property:
    name = "Höhenangabe zum Projekt-Nullpunkt"
    return Property(key, key.ljust(36, "0")[:36], "length", True, name, name=name)


def test_a_value_archicad_shows_twice_under_one_name_is_one_row():
    twice = (elevation("General_ElevationToProjectZero"), elevation("Positioning_ElevationToProjectZero"))
    values = ValuesAfter(tuple(read(one, before=Shown("3,900", "3,900")) for one in twice))
    assert len(values.computed({"executionResults": [would("4,200", "3,900")] * 2})) == 1
    assert len(values.computed({"executionResults": [would("4,200", "3,900"), would("4,100", "3,900")]})) == 2


def test_elements_past_what_archicad_reads_in_time_are_told():
    fit = elements_that_fit([76] * 200)
    assert 0 < fit < 200
    assert fit * 76 * MEASURED_SECONDS_PER_VALUE <= SECONDS_FOR_VALUES
    answered = {"executionResults": [would("3,000", "2,300")]}
    assert Tried(values=ValuesAfter((read(),), reached=200, read=fit), values_answer=answered).values_read == {
        "elements": fit,
        "of": 200,
    }
    assert Tried(values=ValuesAfter((read(),), reached=1, read=1), values_answer=answered).values_read is None
    assert Tried(values=ValuesAfter((read(),), reached=1, read=1)).values_read == {"elements": 0, "of": 1}
    assert Tried(values=ValuesAfter(reached=2, read=2)).values_read is None

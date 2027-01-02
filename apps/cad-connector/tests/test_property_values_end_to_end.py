from dataclasses import replace

import pytest

from cad_simulator.building import FIRST_DOOR, PROPERTY
from change_requests import FIRE, NOWHERE, change, rehearsed, setting

pytestmark = pytest.mark.e2e
SOUND, FEATURES = "Schallschutz/Schalldämmmaß", "Türen/Ausstattung"


@pytest.mark.parametrize(
    ("prop", "value", "held"),
    [
        ("Kosten/Abschnitte", ["1", "2"], (1, 2)),
        ("Kosten/Anteile", ["0.5", "0.00001"], (0.5, 0.00001)),
        ("Kosten/Freigaben", ["true", "false"], (True, False)),
        (SOUND, 0.00001, 0.00001),
        (SOUND, 1e22, 1e22),
        (FEATURES, ["Panikbeschlag", "Türschließer"], ("Panikbeschlag", "Türschließer")),
    ],
)
def test_a_value_of_every_kind_stands_in_the_model_as_it_was_given(office, prop, value, held):
    wanted = rehearsed(office, change(setting(value, prop)))
    applied = office.workspace.result("apply", wanted)
    assert office.archicad.elements[FIRST_DOOR].values[PROPERTY[prop]] == held
    assert applied["notConfirmed"] == []


def test_options_in_another_order_are_no_change(office):
    office.archicad.person_sets(FIRST_DOOR, PROPERTY[FEATURES], ("Türschließer", "Panikbeschlag"))
    found = office.workspace.result("rehearse", change(setting(["Panikbeschlag", "Türschließer"], FEATURES)))
    assert (found["changes"], found["unchanged"]) == ([], 1)


def test_a_number_finds_the_text_a_person_typed_as_a_number(office):
    office.archicad.person_sets(FIRST_DOOR, PROPERTY[FIRE], "30")
    where = [{"property": FIRE, "operator": "eq", "value": 30}]
    assert [one["guid"] for one in office.workspace.result("elements", {"where": where})["rows"]] == [FIRST_DOOR]


def test_a_name_finds_every_element_that_has_it(office):
    doors = office.workspace.result("elements", {"types": ["Door"]})["rows"]
    name = doors[0]["elementId"]
    where = [{"property": "General_ElementID", "operator": "eq", "value": name}]
    asked = {"types": ["Door"], "where": where, "limit": 2, "offset": 0}
    assert office.workspace.result("elements", asked)["total"] == 1
    for door in doors[1:3]:
        office.archicad.put(replace(office.archicad.element(door["guid"]), element_id=name))
    assert office.workspace.result("elements", asked)["total"] == 3


def test_what_differs_from_a_value_includes_what_has_none(office):
    office.archicad.person_sets(FIRST_DOOR, PROPERTY[FIRE], "EI 30")
    counted = {
        operator: office.workspace.result(
            "elements", {"types": ["Door"], "where": [{"property": FIRE, "operator": operator, "value": "EI 30"}]}
        )["total"]
        for operator in ("eq", "ne")
    }
    everything = office.workspace.result("elements", {"types": ["Door"]})["total"]
    assert counted["eq"] == 1
    assert counted["ne"] == everything - 1


def test_what_differs_leaves_out_what_cannot_have_the_property(office):
    found = office.workspace.result("elements", {"where": [{"property": FIRE, "operator": "ne", "value": "EI 30"}]})
    assert {one["type"] for one in found["rows"]} == {"Door", "Window", "Wall", "Slab"}
    assert found["neIncludesEmpty"] is True


def test_an_element_the_model_does_not_have_is_named_and_one_a_condition_left_out_is_not(office):
    asked = {"guids": [FIRST_DOOR, NOWHERE], "types": ["Wall"]}
    found = office.workspace.result("elements", asked)
    assert (found["total"], found["notFound"]) == (0, [NOWHERE])
    assert office.workspace.result("elements", {"guids": [FIRST_DOOR]})["notFound"] == []


def test_a_door_with_none_of_the_options_ticked_is_empty(office):
    def counted(operator: str) -> int:
        where = [{"property": FEATURES, "operator": operator}]
        return office.workspace.result("elements", {"types": ["Door"], "where": where})["total"]

    everything = office.workspace.result("elements", {"types": ["Door"]})["total"]
    assert (counted("empty"), counted("notEmpty")) == (everything, 0)
    office.archicad.person_sets(FIRST_DOOR, PROPERTY[FEATURES], ("Panikbeschlag",))
    assert (counted("empty"), counted("notEmpty")) == (everything - 1, 1)

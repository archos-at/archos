import asyncio
import math
import re

import pytest

from cad_connector.calculation_units import CALCULATION_UNITS, TO_REPORTED, CalculationUnits, ShownUnit
from cad_connector.element_drafts import FieldChange
from cad_connector.measured_units import ANSWERED_UNITS, PARAMETER_UNITS, with_named_units, with_units
from cad_connector.property_catalogue import MEASURES, UNITS, Property, PropertyCatalogue, _type
from cad_connector.shown_fields import ShownFields
from cad_connector.wire import ElementRow
from cad_simulator.schema_check import BUNDLE

DEFINITIONS = BUNDLE["definitions"]
NO_MEASURE = {"Undefined", "Default"}
TYPED_KINDS = [
    one["properties"]["type"]["enum"][0]
    for name, one in DEFINITIONS.items()
    if re.fullmatch(r"Normal\w+PropertyValue", name) and "properties" in one
]
MEASURED = [one for one in DEFINITIONS["PropertyMeasureType"]["enum"] if one not in NO_MEASURE]
LEVEL = Property("General_ElevationToProjectZero", "33333333-0000-4000-8000-000000000003", "length", False, "Höhe")
TURN = Property("Türen/Öffnungswinkel", "77777777-0000-4000-8000-000000000007", "angle", True, "Winkel", custom=True)
NAME = Property("General_ElementID", "55555555-0000-4000-8000-000000000005", "string", True, "ID")
WALL = ElementRow(guid="AAAAAAAA-0000-4000-8000-000000000001", type="Wall", element_id="AW-01", story=0)


@pytest.mark.parametrize("measure", MEASURED)
def test_every_measure_archicad_names_has_its_unit_on_every_way_to_the_agent(measure):
    kind = MEASURES.get(measure)
    assert kind, f"Archicad measures {measure}, and the connector does not know it"
    for collection in ("Single", "List"):
        given = {"propertyCollectionType": collection, "propertyMeasureType": measure, "propertyValueType": "Real"}
        assert measured(_type(given)).column()["unit"] == UNITS[kind]
    assert ANSWERED_UNITS[kind] and TO_REPORTED[kind]


def measured(kind: str | None) -> Property:
    assert kind is not None
    return Property("Own/Measured", "88888888-0000-4000-8000-000000000008", kind, True, "", custom=True)


@pytest.mark.parametrize("kind", TYPED_KINDS)
def test_a_typed_value_says_its_unit_exactly_when_it_measures(kind):
    told = with_named_units({"propertyValues": [{"propertyValue": {"type": kind, "status": "normal", "value": 1.0}}]})
    unit = told["propertyValues"][0]["propertyValue"].get("unit")
    assert unit == ANSWERED_UNITS.get(kind.removesuffix("List"))


def test_a_library_part_parameter_says_what_its_length_or_angle_is_in():
    kinds = (("A", "Length"), ("a", "Angle"), ("gs_name", "String"))
    parameters = [{"name": name, "type": kind, "value": 1.0} for name, kind in kinds]
    told = with_named_units({"gdlParametersOfElements": [{"parameters": parameters}]})
    assert [one.get("unit") for one in told["gdlParametersOfElements"][0]["parameters"]] == ["m", "rad", None]
    assert PARAMETER_UNITS.keys() <= MEASURES.keys()


def test_a_value_that_is_not_there_is_given_no_unit():
    missing = {"type": "length", "status": "notAvailable"}
    assert with_named_units(missing) == missing


class Shown:
    def __init__(self, units: dict) -> None:
        self.units = units

    async def call(self, command: str, params: object = None) -> dict:
        assert command == CALCULATION_UNITS
        return self.units


class Office:
    def __init__(self, units: dict) -> None:
        self.archicad = Shown(units)

    async def catalogue(self) -> PropertyCatalogue:
        return PropertyCatalogue({one.key: one for one in (LEVEL, TURN, NAME)})


def texts(*values: str) -> dict:
    return {"propertyValuesForElements": [{"propertyValues": [{"propertyValue": {"value": one}} for one in values]}]}


def asked(*props: Property, si: bool = False) -> dict:
    return {"properties": [{"propertyId": {"guid": one.guid.lower()}} for one in props], "useSIUnits": si}


def units_of(answer: dict) -> list:
    [element] = answer["propertyValuesForElements"]
    return [one.get("propertyValue", {}).get("unit") for one in element["propertyValues"]]


def test_a_property_answered_as_text_says_the_unit_archicad_shows_it_in():
    office = Office({"length": {"unit": "Centimeter", "decimals": 1}, "angle": {"unit": "Grad", "decimals": 2}})
    answer = asyncio.run(with_units(office, asked(LEVEL, NAME, TURN), texts("420,0", "T-01", "100,00")))
    assert units_of(answer) == ["cm", None, "gon"]


def test_a_property_answered_in_si_says_metres_and_degrees():
    answer = asyncio.run(with_units(Office({}), asked(LEVEL, TURN, si=True), texts("4.2", "90")))
    assert units_of(answer) == ["m", "deg"]


def test_an_answer_with_an_error_in_place_of_a_value_keeps_the_error():
    refused = {"error": {"code": 1, "message": "The element does not exist in the project."}}
    given = {"propertyValuesForElements": [refused, {"propertyValues": [refused]}]}
    assert asyncio.run(with_units(Office({}), asked(LEVEL, si=True), given)) == given


@pytest.mark.parametrize("kind", sorted(TO_REPORTED))
def test_a_value_archicad_computed_says_its_unit_as_a_number_or_as_text(kind):
    factor, symbol = next(iter(TO_REPORTED[kind].values()))
    units = CalculationUnits({kind: ShownUnit(factor, 2, symbol)})
    assert units.told_pair(measured(kind), "2,30", "3,00")[2] == UNITS[kind]
    assert units.told_pair(measured(kind), "2,30", "3'-4\"") == ("2,30", "3'-4\"", symbol)


def test_an_angle_of_the_details_says_it_is_in_degrees():
    shown = ShownFields({}, {})
    turned = shown.row(FieldChange(WALL.guid, "angle", "modify", 0.0, math.pi / 2), WALL)
    assert (turned.after, turned.unit) == (90.0, "deg")
    assert shown.row(FieldChange(WALL.guid, "height", "modify", 2.5, 3.0), WALL).unit is None


class Unread:
    """An office whose answer must name its units by itself."""

    async def catalogue(self) -> PropertyCatalogue:
        raise AssertionError("a typed answer needs no catalogue")


def test_a_typed_answer_names_its_units_without_asking_archicad_again():
    typed = {"propertyValuesForElements": [{"propertyValues": [{"propertyValue": {"type": "length", "value": 4.2}}]}]}
    assert units_of(asyncio.run(with_units(Unread(), asked(LEVEL), typed))) == ["m"]

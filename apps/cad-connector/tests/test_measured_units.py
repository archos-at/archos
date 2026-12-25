import pytest

from cad_connector.calculation_units import TO_REPORTED
from cad_connector.measured_units import ANSWERED_UNITS, with_named_units
from cad_connector.property_catalogue import MEASURES, UNITS, Property, _type
from cad_simulator.schema_check import BUNDLE

DEFINITIONS = BUNDLE["definitions"]
NO_MEASURE = {"Undefined", "Default"}
MEASURED = [one for one in DEFINITIONS["PropertyMeasureType"]["enum"] if one not in NO_MEASURE]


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


def test_a_value_that_is_not_there_is_given_no_unit():
    missing = {"type": "length", "status": "notAvailable"}
    assert with_named_units(missing) == missing

import pytest

from cad_connector.calculation_units import CalculationUnits, ShownUnit
from cad_connector.property_catalogue import Property

LEVEL = Property("General_ElevationToProjectZero", "33333333-0000-4000-8000-000000000003", "length", False, "Höhe")
AREA = Property("Zone_NetArea", "44444444-0000-4000-8000-000000000004", "area", False, "Nettofläche")
NAME = Property("General_ElementID", "55555555-0000-4000-8000-000000000005", "string", True, "ID")
LENGTHS = Property("Own/Lengths", "66666666-0000-4000-8000-000000000006", "lengthList", True, "Längen", custom=True)


@pytest.mark.parametrize(
    ("unit", "shown", "told"),
    [
        (ShownUnit(1.0, 2), "4.90", 4.9),
        (ShownUnit(1.0, 2), "4,90", 4.9),
        (ShownUnit(0.01, 1), "490,0 cm", 4.9),
        (ShownUnit(0.001, 0), "4900", 4.9),
        (ShownUnit(1.0, 2), "-0.25", -0.25),
    ],
)
def test_a_measure_archicad_shows_as_text_is_told_in_metres(unit, shown, told):
    assert CalculationUnits({"length": unit}).told(LEVEL, shown) == pytest.approx(told)


def test_a_text_that_could_be_thousands_or_no_number_stays_as_archicad_wrote_it():
    units = CalculationUnits({"length": ShownUnit(0.001, 0), "area": ShownUnit(1.0, 2)})
    assert units.told(LEVEL, "4,900") == "4,900"
    assert units.told(LEVEL, "3'-4\"") == "3'-4\""
    assert units.told(AREA, "1.234,50") == "1.234,50"


def test_what_is_no_measure_or_has_no_known_unit_stays_as_archicad_wrote_it():
    units = CalculationUnits({"length": ShownUnit(1.0, 2)})
    assert units.told(NAME, "4.90") == "4.90"
    assert units.told(LENGTHS, "4.90") == "4.90"
    assert units.told(AREA, "12.50") == "12.50"

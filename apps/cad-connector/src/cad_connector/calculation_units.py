import logging
import math
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from cad_connector.instances import Instance
from cad_connector.property_catalogue import UNITS, Property
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
CALCULATION_UNITS = "project_get_calculation_units"
SHOWN_NUMBER = re.compile(r"^\s*(-?\d+)(?:[.,](\d+))?\s*[^\d\s]{0,3}\s*$")
TO_REPORTED: Mapping[str, Mapping[str, float]] = {
    "length": {
        "Meter": 1.0,
        "Decimeter": 0.1,
        "Centimeter": 0.01,
        "Millimeter": 0.001,
        "DecFoot": 0.3048,
        "DecInch": 0.0254,
    },
    "area": {
        "SquareMeter": 1.0,
        "SquareCentimeter": 1e-4,
        "SquareMillimeter": 1e-6,
        "SquareFoot": 0.3048**2,
        "SquareInch": 0.0254**2,
    },
    "volume": {
        "CubicMeter": 1.0,
        "Liter": 1e-3,
        "CubicCentimeter": 1e-6,
        "CubicMillimeter": 1e-9,
        "CubicFoot": 0.3048**3,
        "CubicInch": 0.0254**3,
        "CubicYard": 0.9144**3,
    },
    "angle": {"DecimalDegree": 1.0, "Grad": 0.9, "Radian": 180 / math.pi},
}


@dataclass(frozen=True)
class ShownUnit:
    factor: float
    decimals: int


@dataclass(frozen=True)
class CalculationUnits:
    """The units Archicad shows a measured property's value in, so that its text is told as a number in the units
    a read value comes in (see `UNITS`)."""

    measures: Mapping[str, ShownUnit] = field(default_factory=dict)

    def told(self, prop: Property, shown: str) -> Any:
        """Without decimals a separator in the text marks thousands, so that text is told as it stands."""
        unit = self.measures.get(prop.base_type) if prop.base_type in UNITS and not prop.is_list else None
        found = SHOWN_NUMBER.match(shown) if unit else None
        if unit is None or found is None or (found[2] is not None and unit.decimals == 0):
            return shown
        return round(float(f"{found[1]}.{found[2] or 0}") * unit.factor, 12)


NO_UNITS = CalculationUnits()


async def calculation_units(instance: Instance) -> CalculationUnits:
    try:
        answer = await instance.archicad.call(CALCULATION_UNITS)
    except CallFailed as error:
        log.info("The calculation units are not read: %s", error.code)
        return NO_UNITS
    return CalculationUnits(
        {
            measure: ShownUnit(factors[unit], int(given.get("decimals") or 0))
            for measure, factors in TO_REPORTED.items()
            if isinstance(given := answer.get(measure), Mapping) and (unit := given.get("unit")) in factors
        }
    )

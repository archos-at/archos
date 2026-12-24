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
TO_REPORTED: Mapping[str, Mapping[str, tuple[float, str]]] = {
    "length": {
        "Meter": (1.0, "m"),
        "Decimeter": (0.1, "dm"),
        "Centimeter": (0.01, "cm"),
        "Millimeter": (0.001, "mm"),
        "DecFoot": (0.3048, "ft"),
        "DecInch": (0.0254, "in"),
    },
    "area": {
        "SquareMeter": (1.0, "m2"),
        "SquareCentimeter": (1e-4, "cm2"),
        "SquareMillimeter": (1e-6, "mm2"),
        "SquareFoot": (0.3048**2, "ft2"),
        "SquareInch": (0.0254**2, "in2"),
    },
    "volume": {
        "CubicMeter": (1.0, "m3"),
        "Liter": (1e-3, "l"),
        "CubicCentimeter": (1e-6, "cm3"),
        "CubicMillimeter": (1e-9, "mm3"),
        "CubicFoot": (0.3048**3, "ft3"),
        "CubicInch": (0.0254**3, "in3"),
        "CubicYard": (0.9144**3, "yd3"),
    },
    "angle": {"DecimalDegree": (1.0, "deg"), "Grad": (0.9, "gon"), "Radian": (180 / math.pi, "rad")},
}


@dataclass(frozen=True)
class ShownUnit:
    factor: float
    decimals: int
    symbol: str = ""


@dataclass(frozen=True)
class CalculationUnits:
    """The units Archicad shows a measured property's value in, so that its text is told as a number in the units
    a read value comes in (see `UNITS`), or as Archicad wrote it with the unit it is shown in."""

    measures: Mapping[str, ShownUnit] = field(default_factory=dict)

    def told(self, prop: Property, shown: str) -> Any:
        """Without decimals a separator in the text marks thousands, so that text is told as it stands."""
        unit = self._unit(prop)
        found = SHOWN_NUMBER.match(shown) if unit and not prop.is_list else None
        if unit is None or found is None or (found[2] is not None and unit.decimals == 0):
            return shown
        return round(float(f"{found[1]}.{found[2] or 0}") * unit.factor, 12)

    def told_pair(self, prop: Property, before: str, after: str) -> tuple[Any, Any, str | None]:
        told = self.told(prop, before), self.told(prop, after)
        if all(isinstance(one, float) for one in told):
            return *told, UNITS[prop.base_type]
        return before, after, self.shown_symbol(prop)

    def shown_symbol(self, prop: Property) -> str | None:
        unit = self._unit(prop)
        return unit.symbol or None if unit else None

    def _unit(self, prop: Property) -> ShownUnit | None:
        return self.measures.get(prop.base_type) if prop.base_type in UNITS else None


NO_UNITS = CalculationUnits()


async def calculation_units(instance: Instance) -> CalculationUnits:
    try:
        answer = await instance.archicad.call(CALCULATION_UNITS)
    except CallFailed as error:
        log.info("The calculation units are not read: %s", error.code)
        return NO_UNITS
    return CalculationUnits(
        {
            measure: _shown_unit(units[unit], given)
            for measure, units in TO_REPORTED.items()
            if isinstance(given := answer.get(measure), Mapping) and (unit := given.get("unit")) in units
        }
    )


def _shown_unit(unit: tuple[float, str], given: Mapping[str, Any]) -> ShownUnit:
    factor, symbol = unit
    return ShownUnit(factor, int(given.get("decimals") or 0), symbol)

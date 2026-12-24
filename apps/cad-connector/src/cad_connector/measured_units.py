from collections.abc import Mapping, Sequence
from typing import Any

from cad_connector.calculation_units import calculation_units
from cad_connector.instances import Instance

ANSWERED_UNITS: Mapping[str, str] = {"length": "m", "area": "m2", "volume": "m3", "angle": "rad"}
TYPED_UNITS: Mapping[str, str] = {
    **ANSWERED_UNITS,
    **{f"{kind}List": unit for kind, unit in ANSWERED_UNITS.items()},
}
PARAMETER_UNITS: Mapping[str, str] = {"Length": ANSWERED_UNITS["length"], "Angle": ANSWERED_UNITS["angle"]}
SI_TEXT_UNITS: Mapping[str, str] = {**ANSWERED_UNITS, "angle": "deg"}
SI_TEXT = "useSIUnits"
VALUES_OF_ELEMENTS, VALUES, VALUE = "propertyValuesForElements", "propertyValues", "propertyValue"


def unit_it_names(node: Mapping[str, Any]) -> str | None:
    """The unit of a value whose answer says what it measures: a typed property value, or a GDL parameter."""
    if "value" not in node or "unit" in node or not isinstance(kind := node.get("type"), str):
        return None
    return TYPED_UNITS.get(kind) or PARAMETER_UNITS.get(kind)


def with_named_units(node: Any) -> Any:
    if isinstance(node, list):
        return [with_named_units(one) for one in node]
    if not isinstance(node, Mapping):
        return node
    inner = {name: with_named_units(one) for name, one in node.items()}
    unit = unit_it_names(node)
    return inner | {"unit": unit} if unit else inner


def asked_properties(params: Mapping[str, Any] | None) -> list[str]:
    asked = (params or {}).get("properties")
    return [str(one.get("propertyId", {}).get("guid", "")).upper() for one in asked or () if isinstance(one, Mapping)]


async def with_units(instance: Instance, params: Mapping[str, Any] | None, answer: Mapping[str, Any]) -> dict:
    """Every measured value of an answer, with its unit: where Archicad names what a value measures, and where it
    answers a property as the text it shows, in the order the properties were asked."""
    told = with_named_units(answer)
    asked = asked_properties(params)
    if not asked or not _answers_texts(told.get(VALUES_OF_ELEMENTS)):
        return told
    by_guid = {one.guid.upper(): one for one in (await instance.catalogue()).by_key.values()}
    shown = [by_guid.get(guid) for guid in asked]
    if (params or {}).get(SI_TEXT):
        symbols = [SI_TEXT_UNITS.get(one.base_type) if one else None for one in shown]
    else:
        units = await calculation_units(instance)
        symbols = [units.shown_symbol(one) if one else None for one in shown]
    told[VALUES_OF_ELEMENTS] = [_texts_with_units(one, symbols) for one in told[VALUES_OF_ELEMENTS]]
    return told


def _is_text(item: Any) -> bool:
    value = item.get(VALUE) if isinstance(item, Mapping) else None
    return isinstance(value, Mapping) and isinstance(value.get("value"), str) and "type" not in value


def _answers_texts(elements: Any) -> bool:
    each = elements if isinstance(elements, list) else ()
    return any(_is_text(item) for one in each if isinstance(one, Mapping) for item in one.get(VALUES) or ())


def _texts_with_units(element: Any, symbols: Sequence[str | None]) -> Any:
    values = element.get(VALUES) if isinstance(element, Mapping) else None
    if not isinstance(values, list):
        return element
    named = [*symbols, *[None] * (len(values) - len(symbols))]
    return {**element, VALUES: [_text_with_unit(one, symbol) for one, symbol in zip(values, named, strict=False)]}


def _text_with_unit(item: Any, symbol: str | None) -> Any:
    return {**item, VALUE: {**item[VALUE], "unit": symbol}} if symbol and _is_text(item) else item

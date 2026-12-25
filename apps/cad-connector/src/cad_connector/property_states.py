from collections import defaultdict
from collections.abc import AsyncIterator, Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from cad_connector.asked_elements import as_elements
from cad_connector.instances import Instance
from cad_connector.property_catalogue import Property
from cad_connector.wire import CallFailed


@dataclass(frozen=True)
class PropertyState:
    """The value an element shows for a property, and whether it has none of its own: a formula or default gives it."""

    value: Any
    is_default: bool


async def read_states(
    instance: Instance, wanted: Sequence[tuple[str, Property]]
) -> dict[tuple[str, str], PropertyState]:
    known = {prop.key: prop for _, prop in wanted}
    keys: dict[str, list[str]] = defaultdict(list)
    for guid, prop in wanted:
        keys[guid].append(prop.key)
    alike: dict[tuple[str, ...], list[str]] = defaultdict(list)
    for guid, names in keys.items():
        alike[tuple(sorted(names))].append(guid)
    states: dict[tuple[str, str], PropertyState] = {}
    for names, guids in alike.items():
        properties = [known[name] for name in names]
        async for guid, items in _typed_values(instance, guids, properties):
            states |= {
                (guid, prop.key): PropertyState(prop.shown(item), item.get("isDefault") is True)
                for prop, item in zip(properties, items, strict=True)
                if "propertyValue" in item
            }
    return states


async def _typed_values(
    instance: Instance, guids: list[str], properties: list[Property]
) -> AsyncIterator[tuple[str, list[dict]]]:
    asked = {
        "elements": as_elements(guids),
        "properties": [{"propertyId": {"guid": one.guid}} for one in properties],
    }
    answer = await instance.archicad.everything(
        "properties_get_typed_property_values_of_elements", asked, "propertyValuesForElements"
    )
    for guid, found in zip(guids, answer["propertyValuesForElements"], strict=True):
        if "propertyValues" in found:
            yield guid, found["propertyValues"]


async def with_calculated(instance: Instance, properties: Iterable[Property]) -> set[str]:
    """The GUIDs of those whose value a formula gives where an element has none of its own."""
    guids = list(dict.fromkeys(one.guid for one in properties))
    if not guids:
        return set()
    asked = {"properties": [{"propertyId": {"guid": guid}} for guid in guids], "includeAvailability": False}
    try:
        answer = await instance.archicad.everything("properties_get_all_properties", asked, "properties")
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        return set()
    return {one["propertyId"]["guid"].upper() for one in answer["properties"] if one["isExpressionBased"]}

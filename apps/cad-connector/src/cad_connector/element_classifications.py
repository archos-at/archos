from collections.abc import Mapping, Sequence
from typing import Any

from cad_connector.archicad_port import WrongMoment
from cad_connector.asked_elements import as_elements
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

SYSTEMS = "classifications_get_all_classification_systems"
OF_ELEMENTS = "classifications_get_classifications_of_elements"
ITEMS = "classifications_get_details_of_classification_items"


async def read_classifications(instance: Instance, guids: Sequence[str]) -> list[list[dict]] | None:
    """Per element its place in each system it is classified in, or None where Archicad does not say."""
    try:
        return await _read(instance, guids)
    except WrongMoment:
        raise
    except CallFailed as error:
        if error.code != "refused":
            raise
        return None


async def _read(instance: Instance, guids: Sequence[str]) -> list[list[dict]]:
    listed = (await instance.archicad.call(SYSTEMS))["classificationSystems"]
    systems = {_guid(one, "classificationSystemId"): one for one in listed}
    if not systems or not guids:
        return [[] for _ in guids]
    asked = {
        "elements": as_elements(guids),
        "classificationSystemIds": [{"classificationSystemId": {"guid": one}} for one in systems],
    }
    answer = await instance.archicad.everything(OF_ELEMENTS, asked, "elementClassifications")
    found = [_places(one) for one in answer["elementClassifications"]]
    if len(found) != len(guids):
        raise CallFailed("archicad", f"{OF_ELEMENTS} answered for {len(found)} of {len(guids)} elements.")
    items = await _items(instance, sorted({item for places in found for _, item in places}))
    return [
        [_said(systems[system], items[item]) for system, item in places if system in systems and item in items]
        for places in found
    ]


async def _items(instance: Instance, guids: Sequence[str]) -> dict[str, Mapping[str, Any]]:
    if not guids:
        return {}
    asked = {"classificationItemIds": [{"classificationItemId": {"guid": one}} for one in guids]}
    answer = await instance.archicad.call(ITEMS, asked)
    there = [one["classificationItem"] for one in answer["classificationItems"] if "classificationItem" in one]
    return {_guid(one, "classificationItemId"): one for one in there}


def _places(answered: Mapping[str, Any]) -> list[tuple[str, str]]:
    return [
        (_guid(one, "classificationSystemId"), _guid(one, "classificationItemId"))
        for one in answered.get("classificationIds", ())
        if one.get("classificationItemId")
    ]


def _guid(named: Mapping[str, Any], field: str) -> str:
    return named[field]["guid"].upper()


def _said(system: Mapping[str, Any], item: Mapping[str, Any]) -> dict[str, str]:
    return {
        "system": system["name"],
        "edition": system.get("version", ""),
        "code": item["id"],
        "name": item.get("name", ""),
    }

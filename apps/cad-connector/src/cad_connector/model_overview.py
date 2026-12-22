from cad_connector.element_reads import FLOOR_PLAN, read_rows
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed

ATTRIBUTES_BY_TYPE = "attributes_get_attributes_by_type"
CHOICES = ("Category_Position", "Category_RenovationStatus", "Category_StructuralFunction")


async def read_overview(instance: Instance) -> dict:
    summary = await instance.archicad.call("elements_get_model_summary", {"databases": FLOOR_PLAN})
    stories = await instance.stories()
    count, guids = await instance.read_selection()
    rows = await read_rows(instance, guids)
    elements_on = {one["name"]: one["count"] for one in summary["byLayer"]}
    return {
        "projectName": instance.project.name,
        "stories": [{"index": one.index, "name": one.name, "elevation": one.elevation} for one in stories],
        "elementCounts": {one["elementType"]: one["count"] for one in summary["byType"]},
        "selection": {"count": count, "rows": [one.model_dump(by_alias=True) for one in rows]},
        "composites": await _attribute_names(instance, "Composite"),
        "layers": [
            {"name": name, "elements": elements_on.get(name, 0)} for name in await _attribute_names(instance, "Layer")
        ],
        "zoneCategories": await _attribute_names(instance, "ZoneCategory"),
        "choices": await _choices(instance),
    }


async def _attribute_names(instance: Instance, kind: str) -> list[str]:
    try:
        answer = await instance.archicad.everything(ATTRIBUTES_BY_TYPE, {"attributeType": kind}, "attributes")
    except CallFailed as error:
        if error.code == "refused":
            return []
        raise
    return sorted(one["name"] for one in answer["attributes"] if one["name"].isprintable())


async def _choices(instance: Instance) -> dict[str, list[str]]:
    catalogue = await instance.catalogue()
    known = [prop for prop in map(catalogue.get, CHOICES) if prop is not None]
    return {prop.key: list(prop.options or ()) for prop in known}

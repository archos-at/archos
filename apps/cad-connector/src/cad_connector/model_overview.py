from cad_connector.asked_elements import FLOOR_PLAN
from cad_connector.composite_builds import CompositeBuild
from cad_connector.element_reads import read_rows
from cad_connector.instances import Instance
from cad_connector.story_plans import read_builds, unless_it_fails
from cad_connector.wire import CallFailed

CHOICES = ("Category_Position", "Category_RenovationStatus", "Category_StructuralFunction")


async def read_overview(instance: Instance) -> dict:
    summary = await instance.archicad.call("elements_get_model_summary", {"databases": FLOOR_PLAN})
    stories = await instance.stories()
    count, guids = await instance.read_selection()
    rows = await read_rows(instance, guids)
    elements_on = {one["name"]: one["count"] for one in summary["byLayer"] if "name" in one}
    builds = await unless_it_fails("the layers of the composites", _builds(instance)) or []
    return {
        "projectName": instance.project.name,
        "stories": [{"index": one.index, "name": one.name, "elevation": one.elevation} for one in stories],
        "elementCounts": {one["elementType"]: one["count"] for one in summary["byType"]},
        "selection": {"count": count, "rows": [one.model_dump(by_alias=True) for one in rows]},
        "composites": await _attribute_names(instance, "Composite"),
        "compositeThicknesses": {one.name: round(one.thickness, 4) for one in builds},
        "compositeLayers": {
            one.name: [{"name": layer.name, "thickness": round(layer.thickness, 5)} for layer in one.layers]
            for one in builds
        },
        "layers": [
            {"name": name, "elements": elements_on.get(name, 0)} for name in await _attribute_names(instance, "Layer")
        ],
        "zoneCategories": await _attribute_names(instance, "ZoneCategory"),
        "choices": await _choices(instance),
    }


async def _attribute_names(instance: Instance, kind: str) -> list[str]:
    try:
        return sorted((await instance.attributes(kind)).by_name)
    except CallFailed as error:
        if error.code == "refused":
            return []
        raise


async def _builds(instance: Instance) -> list[CompositeBuild]:
    guids = [one.guid for one in (await instance.attributes("Composite")).attributes]
    return sorted((await read_builds(instance, guids)).values(), key=lambda one: one.name)


async def _choices(instance: Instance) -> dict[str, list[str]]:
    catalogue = await instance.catalogue()
    known = [prop for prop in map(catalogue.get, CHOICES) if prop is not None]
    return {prop.key: list(prop.options or ()) for prop in known}

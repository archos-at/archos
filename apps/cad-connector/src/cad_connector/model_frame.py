from collections.abc import Iterable, Mapping, Sequence
from itertools import batched

from cad_connector.archicad_port import ArchicadPort, WrongMoment, canonical
from cad_connector.asked_elements import as_elements
from cad_connector.element_pieces import FORMAT
from cad_connector.instances import Instance
from cad_connector.model_copy import ModelCopy
from cad_connector.wire import CallFailed

SURFACES_AT_ONCE = 20
ELEMENTS_AT_ONCE = 1000
DECIMALS = 6


async def read_frame(instance: Instance, copy: ModelCopy, surfaces: Mapping[str, dict]) -> str:
    """What the elements of one state share: storeys, colours, where the building stands, and which layers are off."""
    placed = await _if_known(instance.archicad, "project_get_geo_location", None)
    found = await _if_known(
        instance.archicad, "ifc_get_ifc_spatial_structure", {"elements": as_elements(copy.one_of_each_story.values())}
    )
    storeys = {one["storyIndex"]: one["story"]["globalId"] for one in found.get("elements", ()) if "story" in one}
    north = placed.get("projectLocation", {}).get("north")
    return canonical(
        {
            "format": FORMAT,
            "projectName": instance.project.name,
            **{name: found.get(name, {}).get("globalId") for name in ("project", "site", "building")},
            "north": None if north is None else round(north, DECIMALS),
            "storeys": [
                {
                    "index": one.index,
                    "name": one.name,
                    "elevation": round(one.elevation, DECIMALS),
                    "globalId": storeys.get(one.index),
                }
                for one in await instance.stories()
            ],
            "hidden": await _on_hidden_layers(instance.archicad, sorted(copy.known)),
            "surfaces": dict(surfaces),
        }
    )


async def _on_hidden_layers(archicad: ArchicadPort, guids: Sequence[str]) -> list[str]:
    shown: set[str] = set()
    for some in batched(guids, ELEMENTS_AT_ONCE):
        asked = {"elements": as_elements(some), "filters": ["IsVisibleByLayer"]}
        try:
            answer = await archicad.everything("elements_filter_elements", asked, "elements")
        except CallFailed as error:
            if error.code != "refused":
                raise
            return []
        shown |= {one["elementId"]["guid"].upper() for one in answer["elements"]}
    return [one for one in guids if one not in shown]


async def read_surfaces(archicad: ArchicadPort, guids: Iterable[str]) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for some in batched(sorted(guids), SURFACES_AT_ONCE):
        asked = {"attributeIds": [{"attributeId": {"guid": one}} for one in some]}
        answer = await archicad.everything("attributes_get_surfaces", asked, "surfaces")
        found |= _shown(some, answer["surfaces"])
    return found


def _shown(guids: Sequence[str], surfaces: Sequence[Mapping]) -> dict[str, dict]:
    return {
        guid: {
            "name": one["name"],
            "color": [round(one["surfaceColor"][part], DECIMALS) for part in ("red", "green", "blue")],
            "transparency": round(one.get("transparency", 0) / 100, DECIMALS),
        }
        for guid, one in zip(guids, surfaces, strict=True)
        if "surfaceColor" in one
    }


async def _if_known(archicad: ArchicadPort, command: str, asked: dict | None) -> dict:
    try:
        return await archicad.call(command, asked)
    except WrongMoment:
        raise
    except CallFailed as error:
        if error.code != "refused":
            raise
        return {}

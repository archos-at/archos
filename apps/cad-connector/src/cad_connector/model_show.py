from collections.abc import Sequence

from cad_connector.element_reads import as_elements, guids_by_ifc_id, read_rows
from cad_connector.instances import Instance
from cad_connector.story_plans import read_plan, unless_it_fails
from cad_connector.wire import CallFailed, ShowGroup, ShowInput

DIMMED = [200, 200, 200, 60]


async def show(instance: Instance, wanted: ShowInput) -> dict:
    if wanted.mode == "clear":
        await _highlight(instance, {})
        return {"shown": 0, "notFound": []}
    colors, missing = await _colored_elements(instance, wanted.groups)
    if wanted.mode == "highlight":
        await _highlight(instance, colors)
        shown = len(colors)
    else:
        refused = await _select(instance, list(colors))
        shown = len(colors) - len(refused)
        missing.extend(refused)
    if wanted.zoom and shown:
        await _zoom(instance, list(colors))
    plan = await unless_it_fails("the floor plan", _plan_of(instance, list(colors))) if colors else None
    return {"shown": shown, "notFound": missing} | ({"plan": plan} if plan else {})


async def _plan_of(instance: Instance, guids: list[str]) -> dict | None:
    return await read_plan(instance, {one.guid: one.story for one in await read_rows(instance, guids)}, {}, (), False)


async def _colored_elements(instance: Instance, groups: Sequence[ShowGroup]) -> tuple[dict[str, list[int]], list[str]]:
    ifc_ids = [one for group in groups for one in group.ifc_global_ids]
    by_ifc_id = await guids_by_ifc_id(instance, ifc_ids)
    given = list(dict.fromkeys(guid for group in groups for guid in group.guids))
    found = {row.guid for row in await read_rows(instance, given)}
    colors: dict[str, list[int]] = {}
    for group in groups:
        named = [guid for one in group.ifc_global_ids for guid in by_ifc_id.get(one, ())]
        color = [int(group.color[at : at + 2], 16) for at in (1, 3, 5)] + [255]
        colors |= dict.fromkeys([*(one for one in group.guids if one in found), *named], color)
    missing = [guid for guid in given if guid not in found]
    missing.extend(one for one in dict.fromkeys(ifc_ids) if not by_ifc_id.get(one))
    return colors, missing


async def _highlight(instance: Instance, colors: dict[str, list[int]]) -> None:
    asked: dict = {"elements": as_elements(colors), "highlightedColors": list(colors.values())}
    if colors:
        asked["nonHighlightedColor"] = DIMMED
    _check(await instance.archicad.call("elements_highlight_elements", asked))


async def _select(instance: Instance, guids: list[str]) -> list[str]:
    _check(await instance.archicad.call("elements_deselect_all"))
    if not guids:
        return []
    answer = await instance.archicad.call(
        "elements_change_selection_of_elements", {"addElementsToSelection": as_elements(guids)}
    )
    results = zip(guids, answer["executionResultsOfAddToSelection"], strict=True)
    return [guid for guid, result in results if not result["success"]]


async def _zoom(instance: Instance, guids: list[str]) -> None:
    await instance.archicad.call("navigator_zoom_to_elements", {"elements": as_elements(guids)})


def _check(result: dict) -> None:
    if not result["success"]:
        raise CallFailed("archicad", result["error"]["message"])

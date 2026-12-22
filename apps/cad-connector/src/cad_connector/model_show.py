from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from cad_connector.element_reads import as_elements, guids_by_ifc_id, read_rows
from cad_connector.instances import Instance
from cad_connector.story_plans import read_plan, unless_it_fails
from cad_connector.visible_story import FLOOR_PLAN_WINDOW, MODEL_WINDOW, StoryView, View, most_common_story
from cad_connector.wire import CallFailed, ShowGroup, ShowInput

DIMMED = [200, 200, 200, 60]
WINDOWS = {FLOOR_PLAN_WINDOW: "plan", MODEL_WINDOW: "3d"}
NOT_HIDDEN = ("IsVisibleByLayer", "IsVisibleByRenovation")
NOT_OPENED = "Archicad did not open the {} window. Nothing was shown."
Stories = Mapping[str, int | None]


@dataclass(frozen=True)
class Seen:
    """What the person sees of the elements, and in which window."""

    window: str
    visible: frozenset[str] = frozenset()
    zoomed: bool | None = None

    def as_result(self) -> dict:
        return {"window": self.window} | ({} if self.zoomed is None else {"zoomed": self.zoomed})


async def show(instance: Instance, wanted: ShowInput) -> dict:
    if wanted.mode == "clear":
        await _highlight(instance, {})
        return {"shown": 0, "notFound": []}
    colors, missing = await _colored_elements(instance, wanted.groups)
    if not colors:
        await _mark(instance, wanted, {})
        return {"shown": 0, "notFound": missing}
    stories = {one.guid: one.story for one in await read_rows(instance, list(colors))}
    seen = await _bring_into_view(instance, wanted, stories)
    refused = await _mark(instance, wanted, colors if seen.visible else {})
    plan = await unless_it_fails("the floor plan", read_plan(instance, stories, {}, (), False))
    shown = len(seen.visible - set(refused))
    return {"shown": shown, "notFound": missing, **seen.as_result()} | ({"plan": plan} if plan else {})


async def _mark(instance: Instance, wanted: ShowInput, colors: dict[str, list[int]]) -> list[str]:
    if wanted.mode == "select":
        return await _select(instance, list(colors))
    await _highlight(instance, colors)
    return []


async def _bring_into_view(instance: Instance, wanted: ShowInput, stories: Stories) -> Seen:
    view = StoryView(instance)
    now = await view.look()
    seen = Seen(WINDOWS.get(now.window, "other") if now else "other")
    for target in _places(now, wanted, stories):
        if target != now and not await view.open(target):
            if wanted.window != "current":
                raise CallFailed("archicad", NOT_OPENED.format("floor plan" if target.is_floor_plan else "3D"))
            continue
        now = target
        seen = await _seen_in(instance, target, wanted, stories)
        if seen.visible:
            break
    return seen


def _places(now: View | None, wanted: ShowInput, stories: Stories) -> list[View]:
    """Where to look for the elements, the best place first; the person's own window where it can show them."""
    model = View(MODEL_WINDOW, None, now.story if now else 0)
    known = [one for one in stories.values() if one is not None]
    plan = [View.of_story(most_common_story(known))] if known else []
    if wanted.window == "3d":
        return [now if now and now.window == MODEL_WINDOW else model]
    if wanted.window == "plan":
        return plan or [View.of_story(now.story if now else 0)]
    if now and now.window == MODEL_WINDOW:
        return [now]
    stay = [now] if now and not now.is_floor_plan and wanted.zoom else []
    return [*stay, *(plan if len(set(known)) == 1 else [model, *plan])]


async def _seen_in(instance: Instance, place: View, wanted: ShowInput, stories: Stories) -> Seen:
    window = WINDOWS.get(place.window, "other")
    there = [guid for guid, story in stories.items() if not place.is_floor_plan or story == place.story]
    visible = await _not_hidden(instance, there, window) if there else frozenset()
    if not wanted.zoom:
        return Seen(window, visible)
    zoomed = bool(there) and await _zoom(instance, there)
    return Seen(window, (visible or frozenset(there)) if zoomed else frozenset(), zoomed)


async def _not_hidden(instance: Instance, guids: Sequence[str], window: str) -> frozenset[str]:
    filters = [*NOT_HIDDEN, "IsVisibleIn3D"] if window == "3d" else list(NOT_HIDDEN)
    try:
        answer = await instance.archicad.call(
            "elements_filter_elements", {"elements": as_elements(guids), "filters": filters}
        )
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        return frozenset(guids)
    return frozenset(one["elementId"]["guid"].upper() for one in answer["elements"])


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


async def _zoom(instance: Instance, guids: list[str]) -> bool:
    """Archicad zooms to what it can select in its window, and refuses when it sees none of the elements there."""
    try:
        return (await instance.archicad.call("navigator_zoom_to_elements", {"elements": as_elements(guids)}))["success"]
    except CallFailed as error:
        if error.code != "archicad":
            raise
        return False


def _check(result: dict) -> None:
    if not result["success"]:
        raise CallFailed("archicad", result["error"]["message"])

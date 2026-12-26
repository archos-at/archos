import logging
from collections import Counter
from collections.abc import Awaitable, Mapping, Sequence
from dataclasses import dataclass

from cad_connector.asked_elements import as_elements
from cad_connector.camera import are_in_one_spot, cuts_away, frame_on_plan
from cad_connector.element_reads import guids_by_ifc_id, read_rows
from cad_connector.instances import Instance
from cad_connector.story_plans import read_plan, unless_it_fails
from cad_connector.visible_story import FLOOR_PLAN_WINDOW, MODEL_WINDOW, StoryView, View, most_common_story
from cad_connector.wire import CallFailed, ShowGroup, ShowInput

log = logging.getLogger(__name__)
DIMMED = [128, 128, 128, 128]
WINDOWS = {FLOOR_PLAN_WINDOW: "plan", MODEL_WINDOW: "3d"}
NOT_HIDDEN = ("IsVisibleByLayer", "IsVisibleByRenovation")
NOT_OPENED = "Archicad did not open the {} window. Nothing was shown."
Stories = Mapping[str, int | None]


@dataclass(frozen=True)
class Seen:
    window: str
    visible: frozenset[str] = frozenset()
    zoomed: bool | None = None
    story: int | None = None

    def as_result(self) -> dict:
        return {"window": self.window} | ({} if self.zoomed is None else {"zoomed": self.zoomed})


async def show(instance: Instance, wanted: ShowInput) -> dict:
    if wanted.mode == "clear":
        await _highlight(instance, {})
        await _calmly(instance.sight.give_back(StoryView(instance)))
        await _calmly(instance.camera.give_back(instance.archicad))
        return {"shown": 0, "notFound": []}
    colors, missing = await _colored_elements(instance, wanted.groups)
    if not colors:
        if wanted.mode == "highlight":
            await _colors_off_view_kept(instance)
        return {"shown": 0, "notFound": missing}
    rows = await read_rows(instance, list(colors))
    stories = {one.guid: one.story for one in rows}
    if wanted.brings_into_view:
        await instance.sight.leave(StoryView(instance))
        seen = await _bring_into_view(instance, wanted, stories, colors)
        await instance.sight.arrive(StoryView(instance))
    else:
        seen = await _where_the_person_looks(instance, wanted, stories, colors)
    refused = await _select(instance, list(colors)) if seen.visible and wanted.mode == "select" else []
    if not seen.visible and wanted.mode == "highlight" and wanted.brings_into_view:
        await _highlight(instance, {})
    drawn = await unless_it_fails("the floor plan", read_plan(instance, stories, {}))
    if drawn:
        _paint(drawn.plan, colors)
    elsewhere = _on_other_stories(seen, stories)
    return (
        {"shown": len(seen.visible - set(refused)), "found": len(colors), "notFound": missing, **seen.as_result()}
        | ({"onOtherStories": elsewhere} if elsewhere else {})
        | ({"plan": drawn.plan} if drawn else {})
    )


async def _where_the_person_looks(
    instance: Instance, wanted: ShowInput, stories: Stories, colors: dict[str, list[int]]
) -> Seen:
    view = StoryView(instance)
    await instance.sight.notice(view)
    now = await view.look()
    if now is None:
        return Seen("other")
    seen = await _seen_in(instance, now, wanted.model_copy(update={"zoom": False}), stories)
    if seen.visible and wanted.mode == "highlight":
        await _highlight(instance, {guid: color for guid, color in colors.items() if guid in seen.visible})
    elif wanted.mode == "highlight":
        await _colors_off_view_kept(instance)
    return seen


def _paint(plan: dict, colors: Mapping[str, Sequence[int]]) -> None:
    for shape in plan["shapes"]:
        if color := colors.get(shape["guid"]):
            shape["color"] = f"#{bytes(color[:3]).hex()}"


def _on_other_stories(seen: Seen, stories: Stories) -> dict[str, int]:
    if seen.window != "plan" or seen.story is None:
        return {}
    others = Counter(story for story in stories.values() if story is not None and story != seen.story)
    return {str(story): others[story] for story in sorted(others)}


async def _bring_into_view(
    instance: Instance, wanted: ShowInput, stories: Stories, colors: dict[str, list[int]]
) -> Seen:
    """Painted before anything moves: the person sees the answer at once, and the way to it after that."""
    view = StoryView(instance)
    now = await view.look()
    is_painted = wanted.mode == "select"
    seen = Seen("other")
    if now:
        seen = Seen(WINDOWS.get(now.window, "other"), story=now.story if now.is_floor_plan else None)
    in_one_spot = await _belong_on_plan(instance, now, wanted, stories)
    for target in _places(now, wanted, stories, in_one_spot):
        if target != now and not await view.open(target):
            if wanted.window != "current":
                raise CallFailed("archicad", NOT_OPENED.format("floor plan" if target.is_floor_plan else "3D"))
            continue
        now = target
        if not is_painted:
            await _highlight(instance, colors)
            is_painted = True
        seen = await _seen_in(instance, target, wanted, stories)
        if seen.visible:
            break
    return seen


async def _belong_on_plan(instance: Instance, now: View | None, wanted: ShowInput, stories: Stories) -> bool:
    if now is None or not now.is_model or not wanted.zoom or len(set(stories.values()) - {None}) != 1:
        return False
    return await are_in_one_spot(instance.archicad, list(stories))


def _places(now: View | None, wanted: ShowInput, stories: Stories, in_one_spot: bool) -> list[View]:
    model = View(MODEL_WINDOW, None, now.story if now else 0)
    known = [one for one in stories.values() if one is not None]
    here = [now.story] if now and now.is_floor_plan and now.story in known else []
    plan = [View.of_story(one) for one in dict.fromkeys([*here, most_common_story(known)])] if known else []
    if wanted.window == "3d":
        return [now if now and now.window == MODEL_WINDOW else model]
    if wanted.window == "plan":
        return plan or [View.of_story(now.story if now else 0)]
    if now and now.window == MODEL_WINDOW:
        return [*(plan if in_one_spot else []), now]
    stay = [now] if now and not now.is_floor_plan and wanted.zoom else []
    return [*stay, *(plan or [model])]


async def _seen_in(instance: Instance, place: View, wanted: ShowInput, stories: Stories) -> Seen:
    window = WINDOWS.get(place.window, "other")
    story = place.story if place.is_floor_plan else None
    there = [guid for guid, at in stories.items() if not place.is_floor_plan or at == place.story]
    visible = await _not_hidden(instance, there, window) if there else frozenset()
    if not wanted.zoom:
        return Seen(window, visible, story=story)
    if not place.is_floor_plan and not place.is_model:
        zoomed = bool(there) and await _zoom(instance, there)
        return Seen(window, (visible or frozenset(there)) if zoomed else frozenset(), zoomed, story)
    zoomed = bool(visible) and await _frame(instance, place, sorted(visible))
    return Seen(window, visible if zoomed else frozenset(), zoomed, story)


async def _frame(instance: Instance, place: View, guids: list[str]) -> bool:
    if place.is_model and await cuts_away(instance.archicad) and not await _zoom(instance, guids):
        return False
    framing = (
        instance.camera.frame(instance.archicad, guids) if place.is_model else frame_on_plan(instance.archicad, guids)
    )
    await _calmly(framing)
    return True


async def _calmly(moving: Awaitable[object]) -> None:
    """The elements are marked already: an Archicad that keeps its view costs the way to them, not the answer."""
    try:
        await moving
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        log.warning("Archicad kept its view: %s", error.code)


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


async def _colors_off_view_kept(instance: Instance) -> None:
    await _highlight(instance, {})
    instance.sight.forget()
    instance.camera.forget()


async def end_left_highlight(instance: Instance) -> None:
    """Archicad keeps a highlight over a new project and a new connector, which then offers no way to end it."""
    if instance.colors_known:
        return
    try:
        await _highlight(instance, {})
    except CallFailed as error:
        if error.code == "unavailable":
            instance.colors_known = False
            raise
        log.warning("A highlight left in Archicad was not ended: %s", error.code)


async def _highlight(instance: Instance, colors: dict[str, list[int]]) -> None:
    instance.colors_known = True
    asked: dict = {"elements": as_elements(colors), "highlightedColors": list(colors.values())}
    if colors:
        asked["nonHighlightedColor"] = DIMMED
    _check(await instance.archicad.call("elements_highlight_elements", asked))
    instance.highlighted = bool(colors)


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

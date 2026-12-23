import asyncio
import logging
import re
import time
from collections.abc import Callable, Mapping

from cad_connector.asked_elements import as_elements
from cad_connector.element_details import exists, read_details
from cad_connector.instances import BeforeWriting, Instance
from cad_connector.phases import phase
from cad_connector.story_plans import named_zones, still_as_before
from cad_connector.undo_history import History
from cad_connector.visible_story import StoryView, most_common_story, story_view
from cad_connector.wire import CallFailed, ZonesInput

log = logging.getLogger(__name__)
UPDATE = "elements_update_zones"
UPDATE_SECONDS = 10.0
LOOK_SECONDS = 0.3
LEAST_SECONDS = 10.0
GUID = re.compile(r"[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}")
Zones = Mapping[str, dict]


async def update_zones(
    instance: Instance, wanted: ZonesInput, remaining: Callable[[], float], before_writing: BeforeWriting
) -> dict:
    with phase("zones"):
        details = await read_details(instance, wanted.zones)
    zones = {guid: one for guid, one in details.items() if exists(one) and one["type"] == "Zone"}
    left, trail = zones, wanted.trail
    async with story_view(instance) as view:
        if zones and remaining() > LEAST_SECONDS:
            await before_writing()
            history = await History.watched(instance, trail.name, trail.steps) if trail else None
            left = await _updated(view, zones, remaining)
            if history and trail and len(left) < len(zones):
                await history.after()
                trail = trail.model_copy(update={"steps": history.steps})
    updated = {guid: one for guid, one in zones.items() if guid not in left}
    result = {"updatedZones": named_zones(updated), "outdatedZones": named_zones(left)}
    return result | ({"trail": trail.model_dump(by_alias=True)} if trail else {})


async def _updated(view: StoryView, zones: Zones, remaining: Callable[[], float]) -> Zones:
    instance = view.instance
    with phase("view"):
        await view.show(most_common_story(int(one["floorIndex"]) for one in zones.values()))
    with phase("ask"):
        selected = await _selection(instance)
        asked = await _ask(instance, zones)
    if not asked:
        return zones
    with phase("wait"):
        left = await _left_after(instance, asked, min(UPDATE_SECONDS, remaining() - LEAST_SECONDS / 2))
    if len(left) == len(asked):
        return zones
    instance.changed()
    try:
        with phase("selection"):
            await _select_again(instance, selected, asked)
    except CallFailed as error:
        log.info("The selection was not put back: %s", error.code)
    return {guid: one for guid, one in zones.items() if guid in left or guid not in asked}


async def _left_after(instance: Instance, asked: Zones, seconds: float) -> Zones:
    """Archicad works all of them out at once and then selects nothing: whichever shows first ends the wait."""
    ends = time.monotonic() + seconds
    while True:
        await asyncio.sleep(LOOK_SECONDS)
        done = not await _selection(instance)
        left = await still_as_before(instance, asked)
        if done or len(left) < len(asked) or time.monotonic() >= ends:
            return left


async def _ask(instance: Instance, zones: Zones) -> Zones:
    """Archicad updates all of the zones or none, so the ones it names as not editable are left out."""
    refused = await _refusal(instance, zones)
    if refused is None:
        return zones
    named = set(GUID.findall(refused.upper()))
    others = {guid: one for guid, one in zones.items() if guid not in named}
    if len(others) in (0, len(zones)):
        return {}
    return others if await _refusal(instance, others) is None else {}


async def _refusal(instance: Instance, zones: Zones) -> str | None:
    if not zones:
        raise ValueError("Without a zone Archicad would update every zone of the project.")
    asked = {"zones": as_elements(zones), "keepStampPosition": True}
    try:
        result = await instance.archicad.call(UPDATE, asked)
    except CallFailed as error:
        if error.code != "archicad":
            raise
        return error.message
    return None if result["success"] else result["error"]["message"]


async def _selection(instance: Instance) -> list[str]:
    answer = await instance.archicad.everything("elements_get_selected_elements", None, "elements")
    return [one["elementId"]["guid"].upper() for one in answer["elements"]]


async def _select_again(instance: Instance, before: list[str], zones: Zones) -> None:
    """Only once the update ran: it works on what is selected then, and on every zone when nothing is."""
    now = await _selection(instance)
    if now == before or not zones.keys() >= set(now):
        return
    if now:
        await instance.archicad.call("elements_deselect_all")
    if before:
        await instance.archicad.call(
            "elements_change_selection_of_elements", {"addElementsToSelection": as_elements(before)}
        )

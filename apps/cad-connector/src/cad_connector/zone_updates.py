import asyncio
import logging
import re
import time
from collections.abc import Callable, Mapping
from types import MappingProxyType
from typing import Any

from cad_connector.asked_elements import as_elements
from cad_connector.element_details import exists, leaves_of, read_details
from cad_connector.instances import BeforeWriting, Instance
from cad_connector.persons_selection import select_again, selected
from cad_connector.phases import phase
from cad_connector.story_plans import named_zones, still_as_before
from cad_connector.undo_history import History
from cad_connector.visible_story import StoryView, most_common_story, story_view
from cad_connector.wire import CallFailed, ZonesInput
from cad_connector.zone_areas import measured_change

log = logging.getLogger(__name__)
UPDATE = "elements_update_zones"
UPDATE_SECONDS = 10.0
LOOK_SECONDS = 0.3
LEAST_SECONDS = 10.0
SECONDS_TO_FINISH = 30.0
GUID = re.compile(r"[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}")
NO_ROOM = "It is no room of this project."
NOT_UPDATED = "Archicad did not bring it up to date in the time there was."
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
    result = {"updatedZones": named_zones(await _measured(instance, updated)), "outdatedZones": named_zones(left)}
    return result | ({"trail": trail.model_dump(by_alias=True)} if trail else {})


async def zones_brought_along(
    view: StoryView, zones: Zones, history: History, remaining: Callable[[], float]
) -> Zones | None:
    """Updates the rooms beside a change before its last steps save or send them, and gives those left over."""
    if remaining() <= UPDATE_SECONDS + SECONDS_TO_FINISH:
        return zones
    try:
        left = await _updated(view, zones, remaining)
    except CallFailed as error:
        log.warning("The rooms beside the change were not updated within it: %s", error.code)
        return zones
    if len(left) < len(zones):
        await history.after()
    return left


async def update_named_rooms(
    instance: Instance, params: Mapping[str, Any], remaining: Callable[[], float]
) -> dict[str, Any]:
    named = [one["elementId"]["guid"].upper() for one in params["zones"]]
    details = await read_details(instance, list(dict.fromkeys(named)))
    zones = {guid: one for guid, one in details.items() if exists(one) and one["type"] == "Zone"}
    refused = dict.fromkeys(details.keys() - zones.keys(), NO_ROOM)
    if zones:
        settings = {name: one for name, one in params.items() if name != "zones"}
        async with story_view(instance) as view:
            refused |= await _updated_or_why_not(view, zones, settings, remaining)
    return {
        "executionResults": [
            {"success": False, "error": {"message": refused[guid]}} if guid in refused else {"success": True}
            for guid in named
        ]
    }


async def _updated_or_why_not(
    view: StoryView, zones: Zones, settings: Mapping[str, Any], remaining: Callable[[], float]
) -> dict[str, str]:
    instance = view.instance
    await view.show(most_common_story(int(one["floorIndex"]) for one in zones.values()))
    before = await selected(instance)
    asked, why = await _ask(instance, zones, settings)
    refused = {guid: why or "" for guid in zones if guid not in asked}
    if not asked:
        return refused
    done, _ = await _left_after(instance, asked, min(UPDATE_SECONDS, remaining() - LEAST_SECONDS / 2))
    await select_again(instance, before, but_only_over=asked)
    return refused if done else refused | dict.fromkeys(asked, NOT_UPDATED)


async def _measured(instance: Instance, zones: Zones) -> Zones:
    """The area of each room's outline before and after Archicad worked it out anew."""
    now = await read_details(instance, list(zones)) if zones else {}
    measured = {
        guid: measured_change(leaves_of(one), leaves_of(now.get(guid)))
        for guid, one in zones.items()
        if not _is_drawn_by_hand(one)
    }
    return {guid: one | ({"area": measured[guid]} if measured.get(guid) else {}) for guid, one in zones.items()}


def _is_drawn_by_hand(zone: Mapping) -> bool:
    return zone["details"].get("isManual") is True


async def _updated(view: StoryView, zones: Zones, remaining: Callable[[], float]) -> Zones:
    instance = view.instance
    with phase("view"):
        await view.show(most_common_story(int(one["floorIndex"]) for one in zones.values()))
    with phase("ask"):
        before = await selected(instance)
        asked, _ = await _ask(instance, zones)
    if not asked:
        return zones
    with phase("wait"):
        _, left = await _left_after(instance, asked, min(UPDATE_SECONDS, remaining() - LEAST_SECONDS / 2))
    if len(left) == len(asked):
        return zones
    instance.changed()
    with phase("selection"):
        await select_again(instance, before, but_only_over=asked)
    return {guid: one for guid, one in zones.items() if guid in left or guid not in asked}


async def _left_after(instance: Instance, asked: Zones, seconds: float) -> tuple[bool, Zones]:
    """Archicad works all of them out at once and then selects nothing: whichever shows first ends the wait."""
    ends = time.monotonic() + seconds
    while True:
        await asyncio.sleep(LOOK_SECONDS)
        done = not await selected(instance)
        left = await still_as_before(instance, asked)
        if done or len(left) < len(asked):
            return True, {guid: one for guid, one in left.items() if not _is_drawn_by_hand(one)}
        if time.monotonic() >= ends:
            return False, left


async def _ask(
    instance: Instance, zones: Zones, settings: Mapping[str, Any] = MappingProxyType({})
) -> tuple[Zones, str | None]:
    """Archicad updates all of the zones or none, so the ones it names as not editable are left out."""
    refused = await _refusal(instance, zones, settings)
    if refused is None:
        return zones, None
    named = set(GUID.findall(refused.upper()))
    others = {guid: one for guid, one in zones.items() if guid not in named}
    if len(others) in (0, len(zones)):
        return {}, refused
    return (others if await _refusal(instance, others, settings) is None else {}), refused


async def _refusal(instance: Instance, zones: Zones, settings: Mapping[str, Any]) -> str | None:
    if not zones:
        raise ValueError("Without a zone Archicad would update every zone of the project.")
    asked = {"keepStampPosition": True, **settings, "zones": as_elements(zones)}
    try:
        result = await instance.archicad.call(UPDATE, asked)
    except CallFailed as error:
        if error.code != "archicad":
            raise
        return error.message
    return None if result["success"] else result["error"]["message"]

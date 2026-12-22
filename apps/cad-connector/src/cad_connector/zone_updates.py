import asyncio
import logging
import re
import time
from collections.abc import Callable, Mapping

from cad_connector.element_reads import as_elements
from cad_connector.instances import Instance
from cad_connector.story_plans import still_as_before
from cad_connector.visible_story import StoryView, most_common_story
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
UPDATE = "elements_update_zones"
UPDATE_SECONDS = 6.0
LOOK_SECONDS = 0.3
LEAST_SECONDS = 10.0
GUID = re.compile(r"[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}")
Zones = Mapping[str, dict]


async def bring_up_to_date(view: StoryView, zones: Zones, remaining: Callable[[], float]) -> Zones:
    """Has Archicad work the zones out again, and answers the ones it left as they were. Never costs the change."""
    if not zones or remaining() < LEAST_SECONDS:
        return zones
    try:
        return await _updated(view, zones, remaining)
    except Exception as error:
        log.warning("The zones were not brought up to date: %s", getattr(error, "code", type(error).__name__))
        return zones


async def _updated(view: StoryView, zones: Zones, remaining: Callable[[], float]) -> Zones:
    instance = view.instance
    await view.show(most_common_story(int(one["floorIndex"]) for one in zones.values()))
    selected = await _selection(instance)
    asked = await _ask(instance, zones)
    if not asked:
        return zones
    left, ends = asked, time.monotonic() + min(UPDATE_SECONDS, remaining() - LEAST_SECONDS / 2)
    while left and time.monotonic() < ends:
        await asyncio.sleep(LOOK_SECONDS)
        left = await still_as_before(instance, asked)
    if len(left) == len(asked):
        view.stay()
        return zones
    instance.changed()
    try:
        await _select_again(instance, selected, asked)
    except CallFailed as error:
        log.info("The selection was not put back: %s", error.code)
    return {guid: one for guid, one in zones.items() if guid in left or guid not in asked}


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

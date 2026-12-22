import asyncio
import logging
import time
from collections import Counter
from collections.abc import Awaitable, Iterable, Mapping, Sequence
from typing import Any

from cad_connector.attribute_names import read_composites
from cad_connector.composite_builds import CompositeBuild
from cad_connector.created_elements import Creation
from cad_connector.element_details import exists, flattened, leaves_of, read_details, row_of, same
from cad_connector.element_reads import rows_of_story
from cad_connector.instances import Cached, Instance
from cad_connector.plan_shapes import Outline, faces_of, lies_on, odd_ones, outline_of
from cad_connector.story_elements import DRAWN_TYPES, StoryElements

log = logging.getLogger(__name__)
SHAPES = 1500
POINTS = 20_000
ROOM_NAME = 100
DETAILS_AT_ONCE = 100
SURROUNDINGS_SECONDS = 0.8
PICTURE_SECONDS = 2.5
BACK_TO_FRONT = ("Slab", "Zone", "Roof", "Column", "Wall", "Door", "Window")


async def unless_it_fails[Found](what: str, reading: Awaitable[Found]) -> Found | None:
    """What only adds to an answer is left out when it cannot be read, and never costs the answer."""
    try:
        async with asyncio.timeout(PICTURE_SECONDS):
            return await reading
    except Exception as error:
        log.info("Left out of the answer: %s (%s)", what, type(error).__name__)
        return None


async def read_plan(
    instance: Instance,
    marked: Mapping[str, int | None],
    known: Mapping[str, dict],
    creations: Sequence[Creation] = (),
    compared: bool = True,
) -> dict | None:
    counted = Counter(one for one in [*marked.values(), *(one.story for one in creations)] if one is not None)
    if not counted:
        return None
    story = counted.most_common(1)[0][0]
    around = await _surroundings(instance, story, DRAWN_TYPES)
    here = [guid for guid, one in marked.items() if one == story][:SHAPES]
    details = {**around.details, **{guid: one for guid, one in known.items() if exists(one)}}
    details |= await _read_missing(instance, here, details)
    owners = filter(None, (_owner(details[guid]) for guid in here if guid in details))
    details |= await _read_missing(instance, owners, details)
    leaves = {guid: leaves_of(one) for guid, one in details.items() if guid in around.details or guid in marked}
    owned = {guid: leaves_of(details.get(_owner(details[guid]))) for guid in leaves}
    drawn = {guid: outline_of(details[guid]["type"], one, owned[guid]) for guid, one in leaves.items()}
    odd = odd_ones({guid: (details[guid]["type"], leaves[guid]) for guid in here if guid in leaves}) if compared else ()
    new = [_shape(None, one.type, _outline_of_new(one), "changed") for one in creations if one.story == story]
    affected = [
        _shape(
            guid,
            details[guid]["type"],
            drawn[guid],
            "odd" if guid in odd else "changed",
            zone_name_or_number(details[guid]),
        )
        for guid in here
        if guid in leaves
    ]
    context = [
        _shape(one.guid, one.type, drawn[one.guid], "context", zone_name_or_number(details[one.guid]))
        for kind in DRAWN_TYPES
        for one in around.rows
        if one.type == kind and one.guid in around.details and one.guid not in marked
    ]
    shapes = _within_limits([*affected, *new, *context])
    names = {one.index: one.name for one in await instance.stories()}
    return {"story": story, "storyName": names.get(story), "shapes": shapes} if shapes else None


async def _surroundings(instance: Instance, story: int, kinds: tuple[str, ...]) -> StoryElements:
    cached = instance.story_caches.get(story)
    if cached is None or not cached.is_fresh(instance.revision):
        revision = instance.revision
        cached = Cached(StoryElements(await rows_of_story(instance, story, DRAWN_TYPES)), revision)
        instance.story_caches[story] = cached
    ends_at, missing = time.monotonic() + SURROUNDINGS_SECONDS, cached.value.missing(kinds)[:SHAPES]
    while missing and time.monotonic() < ends_at:
        cached.value.keep(await read_details(instance, missing[:DETAILS_AT_ONCE]))
        missing = missing[DETAILS_AT_ONCE:]
    return cached.value


async def _read_missing(instance: Instance, guids: Iterable[str], known: Mapping[str, dict]) -> dict[str, dict]:
    found = await read_details(instance, [guid for guid in guids if guid not in known])
    return {guid: one for guid, one in found.items() if exists(one)}


def _owner(detail: Mapping) -> str | None:
    owner = (detail.get("details") or {}).get("ownerElementId")
    return owner["guid"].upper() if owner else None


def _outline_of_new(one: Creation) -> Outline | None:
    host = leaves_of(one.host) or flattened(one.host)
    return outline_of(one.type, one.place if one.place is not None else flattened(one.given), host)


def zone_name_or_number(detail: Mapping) -> str | None:
    if detail["type"] != "Zone":
        return None
    given = (detail["details"].get(one) for one in ("name", "numberStr"))
    return next((one.strip()[:ROOM_NAME] for one in given if isinstance(one, str) and one.strip()), None)


def _shape(guid: str | None, kind: str, outline: Outline | None, role: str, name: str | None = None) -> dict | None:
    if outline is None:
        return None
    shape = {"guid": guid, "type": kind, "points": list(outline.points), "closed": outline.closed, "role": role}
    return {**shape, "name": name} if name else shape


def _within_limits(shapes: Iterable[dict | None]) -> list[dict]:
    """The affected ones first as long as there is room, then put in the order to paint them."""
    kept: list[dict] = []
    left = POINTS
    for one in filter(None, shapes):
        left -= len(one["points"])
        if left < 0 or len(kept) == SHAPES:
            break
        kept.append(one)
    depth = {kind: at for at, kind in enumerate(BACK_TO_FRONT)}
    return sorted(kept, key=lambda one: (one["role"] != "context", depth.get(one["type"], len(depth))))


async def read_builds(instance: Instance, guids: Iterable[str]) -> dict[str, CompositeBuild]:
    wanted = dict.fromkeys(guids)
    unread = [one for one in wanted if one not in instance.build_caches or not instance.build_caches[one].is_fresh(0)]
    if unread:
        materials = await instance.attributes("BuildingMaterial")
        for guid, build in (await read_composites(instance.archicad, unread, materials)).items():
            instance.build_caches[guid] = Cached(build, 0)
    return {guid: instance.build_caches[guid].value for guid in wanted if guid in instance.build_caches}


async def zones_behind(instance: Instance, walls: Sequence[tuple[int, Mapping[str, Any], Sequence[str]]]) -> dict:
    """The zones that follow the walls around them and border a wall face that moves: by GUID, as they are now."""
    found: dict[str, dict] = {}
    for story in dict.fromkeys(one for one, _, _ in walls):
        around = await _surroundings(instance, story, ("Zone",))
        if around.missing(("Zone",)):
            raise TimeoutError
        edges = [
            (wall, faces[0 if name == "outerFace" else 1])
            for at, wall, moving in walls
            if at == story and (faces := faces_of(wall))
            for name in moving
        ]
        for guid, detail in around.details.items():
            if detail.get("type") == "Zone" and _follows_walls(detail) and _borders(detail, edges):
                found[guid] = detail
    return found


def _follows_walls(zone: Mapping) -> bool:
    return zone["details"].get("isManual") is False and zone["details"].get("boundaryMethod") == "InnerEdge"


def _borders(zone: Mapping, edges: Iterable[tuple[Mapping, float]]) -> bool:
    outline = outline_of("Zone", leaves_of(zone))
    return outline is not None and any(lies_on(outline, wall, face) for wall, face in edges)


def named_zones(zones: Mapping[str, dict]) -> list[dict]:
    rows = {guid: row_of(guid, one) for guid, one in zones.items()}
    return [
        {
            "guid": guid,
            "elementId": rows[guid].element_id,
            "story": rows[guid].story,
            "name": one["details"].get("name"),
            "number": one["details"].get("numberStr"),
        }
        for guid, one in zones.items()
    ]


async def still_as_before(instance: Instance, zones: Mapping[str, dict]) -> dict[str, dict]:
    now = await read_details(instance, zones)
    return {
        guid: one
        for guid, one in zones.items()
        if exists(now[guid]) and same(one["details"].get("polygonOutline"), now[guid]["details"].get("polygonOutline"))
    }

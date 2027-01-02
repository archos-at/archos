import asyncio
import contextlib
import logging
import time
from collections import Counter
from collections.abc import Awaitable, Iterable, Mapping, Sequence
from types import MappingProxyType
from typing import Any, NamedTuple

from cad_connector.attribute_names import read_composites
from cad_connector.composite_builds import CompositeBuild
from cad_connector.created_elements import Creation
from cad_connector.element_boxes import Box, solid_boxes
from cad_connector.element_details import exists, flattened, leaves_of, read_details, row_of, same
from cad_connector.element_reads import rows_of_story
from cad_connector.instances import Cached, Instance, Story
from cad_connector.plan_shapes import Leaves, Outline, Spot, faces_of, lies_on, odd_ones, outline_of, outline_of_box
from cad_connector.story_elements import DRAWN_TYPES, StoryElements
from cad_connector.story_heights import (
    UPRIGHT,
    Rise,
    rise_after,
    rise_of,
    rise_of_box,
    silhouettes,
    storey_height,
    storeys_under,
)
from cad_connector.wall_sections import faces_of_new
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
SHAPES = 1500
POINTS = 20_000
ROOM_NAME = 100
DETAILS_AT_ONCE = 100
SURROUNDINGS_SECONDS = 0.8
BELOW_SECONDS = 0.8
BOXES_SECONDS = 0.8
PICTURE_SECONDS = 2.5
PLANS_SECONDS = 5.0
ROLES = ("context", "left", "changed")
BACK_TO_FRONT = ("Slab", "Zone", "Roof", "Column", "Wall", "Door", "Window")


async def unless_it_fails[Found](
    what: str, reading: Awaitable[Found], seconds: float = PICTURE_SECONDS
) -> Found | None:
    """What only adds to an answer is left out when it cannot be read, and never costs the answer."""
    try:
        async with asyncio.timeout(seconds):
            return await reading
    except Exception as error:
        log.info("Left out of the answer: %s (%s)", what, type(error).__name__)
        return None


class Room(NamedTuple):
    shapes: int
    points: int

    def without(self, plan: Mapping) -> "Room":
        return Room(self.shapes - len(plan["shapes"]), self.points - sum(len(one["points"]) for one in plan["shapes"]))

    def shared_by(self, count: int) -> "Room":
        return Room(min(SHAPES, self.shapes // count), min(POINTS, self.points // count))


ROOM = Room(SHAPES, POINTS)
FURTHER_ROOM = Room(2 * SHAPES, 30_000)


class Drawn(NamedTuple):
    plan: dict
    details: Mapping[str, dict]
    whole: bool


class Standing(NamedTuple):
    guid: str
    detail: dict
    leaves: Leaves
    host: Leaves
    outline: Outline | None
    rise: Rise | None

    def drawn(self, role: str) -> dict | None:
        name = zone_name_or_number(self.detail)
        return _shape(self.guid, self.detail["type"], self.outline, role, name, self.rise)


class DrawnStories(NamedTuple):
    plan: dict
    further: list[dict]
    details: Mapping[str, dict]


def unlike_others(details: Mapping[str, dict], marked: Mapping[str, int | None]) -> list[str]:
    changed = {guid: (one["type"], leaves_of(one)) for guid, one in details.items() if guid in marked and exists(one)}
    odd = odd_ones(changed)
    return [guid for guid in marked if guid in odd] if len(odd) < len(changed) else []


def _busiest_first(marked: Mapping[str, int | None], creations: Sequence[Creation]) -> list[int]:
    counted = Counter(one for one in [*marked.values(), *(one.story for one in creations)] if one is not None)
    return [story for story, _ in counted.most_common()]


async def read_plan(instance: Instance, marked: Mapping[str, int | None]) -> Drawn | None:
    stories = _busiest_first(marked, ())
    return await _plan_of(instance, stories[0], marked, {}) if stories else None


async def read_plans(
    instance: Instance,
    marked: Mapping[str, int | None],
    known: Mapping[str, dict],
    creations: Sequence[Creation],
    afterwards: Mapping[str, Leaves],
) -> DrawnStories | None:
    stories = _busiest_first(marked, creations)
    drawn: dict[int, Drawn] = {}
    room, ends_at = FURTHER_ROOM, time.monotonic() + PLANS_SECONDS
    for at, story in enumerate(stories):
        own = room.shared_by(len(stories) - at) if drawn else ROOM
        reading = _plan_of(instance, story, marked, known, creations, afterwards, own)
        found = await unless_it_fails("the floor plan", reading, min(PICTURE_SECONDS, ends_at - time.monotonic()))
        if found is None or (drawn and not found.whole):
            continue
        room = room.without(found.plan) if drawn else room
        drawn[story] = found
    if not drawn:
        return None
    first, *further = (one.plan for one in drawn.values())
    missing = [one for one in stories if one not in drawn]
    known_stories = await unless_it_fails("the names of the stories", instance.stories()) if missing else None
    names = {one.index: one.name for one in known_stories or ()}
    further += [{"story": one, "storyName": names.get(one), "shapes": []} for one in missing]
    return DrawnStories(first, further, {guid: one for plan in drawn.values() for guid, one in plan.details.items()})


async def _plan_of(
    instance: Instance,
    story: int,
    marked: Mapping[str, int | None],
    known: Mapping[str, dict],
    creations: Sequence[Creation] = (),
    afterwards: Mapping[str, Leaves] = MappingProxyType({}),
    room: Room = ROOM,
) -> Drawn | None:
    around = await _surroundings(instance, story, DRAWN_TYPES)
    all_here = [guid for guid, one in marked.items() if one == story]
    here = dict.fromkeys(all_here[:SHAPES])
    details = {**around.details, **{guid: one for guid, one in known.items() if exists(one)}}
    details |= await _read_missing(instance, here, details)
    added = [one for one in creations if one.story == story]
    owners = filter(
        None, map(_owner, [*(details[guid] for guid in here if guid in details), *(one.host for one in added)])
    )
    details |= await _read_missing(instance, owners, details)
    leaves = {guid: leaves_of(one) for guid, one in details.items() if guid in around.details or guid in here}
    owned = {guid: leaves_of(details.get(_owner(details[guid]))) for guid in leaves}
    drawn = {guid: outline_of(details[guid]["type"], one, owned[guid]) for guid, one in leaves.items()}
    stories = await instance.stories()
    own = next((one for one in stories if one.index == story), None)
    rises = {
        guid: rise_of(details[guid]["type"], one, owned[guid], own.elevation) for guid, one in leaves.items() if own
    }
    boxes = await _boxes_read_in_time(instance, [guid for guid in here if guid in leaves and drawn[guid] is None])
    drawn |= {guid: outline_of_box(one) for guid, one in boxes.items()}
    rises |= {guid: rise_of_box(one, own.elevation) for guid, one in boxes.items() if own}
    builds = await _builds_of_new(instance, added)
    new = [_drawn_where_it_goes_or_what_it_is_put_to(one, own, stories, details, builds) for one in added]

    def standing(guid: str) -> Standing:
        return Standing(guid, details[guid], leaves[guid], owned[guid], drawn[guid], rises.get(guid))

    affected = [shape for guid in here if guid in leaves for shape in _now_and_then(standing(guid), afterwards, own)]
    context = [
        standing(one.guid).drawn("context")
        for kind in DRAWN_TYPES
        for one in around.rows
        if one.type == kind and one.guid in around.details and one.guid not in marked
    ]
    if not any([*affected, *new]):
        return None
    told = [one for one in [*affected, *new] if one]
    shapes = _within_limits([*told, *context], room)
    plan = {"story": story, "storyName": own.name if own else None, "shapes": shapes}
    around_it = await _building_around(instance, stories, own, shapes) if own else {}
    whole = len(here) == len(all_here) and sum(one["role"] != "context" for one in shapes) == len(told)
    return Drawn(plan | around_it, details, whole)


def _now_and_then(one: Standing, afterwards: Mapping[str, Leaves], own: Story | None) -> list[dict | None]:
    if one.guid not in afterwards:
        return [one.drawn("changed")]
    after, carrier = {**one.leaves, **afterwards[one.guid]}, _owner(one.detail)
    if there := _at_another_place(one, after, own):
        return [one.drawn("left") | {"guid": None, "leftBy": one.guid}, there]
    host = {**one.host, **afterwards.get(carrier or "", {})}
    becomes = rise_after(one.detail["type"], one.leaves, after, host, own.elevation) if own else None
    return [_risen(one.drawn("changed"), one.rise, becomes)]


def _at_another_place(one: Standing, after: Leaves, own: Story | None) -> dict | None:
    kind, outline = one.detail["type"], outline_of(one.detail["type"], after, one.host)
    if outline is None or one.outline is None or outline == one.outline:
        return None
    rise = rise_of(kind, after, one.host, own.elevation) if own else None
    return _shape(one.guid, kind, outline, "changed", zone_name_or_number(one.detail), rise)


def _risen(shape: dict | None, was: Rise | None, becomes: Rise | None) -> dict | None:
    if not shape or not was or not becomes or becomes.drawn() == was.drawn():
        return shape
    return {**shape, **becomes.drawn(), "was": was.drawn()}


async def _building_around(instance: Instance, stories: Sequence[Story], own: Story, shapes: list[dict]) -> dict:
    height = storey_height(stories, own)
    upright = [one for one in shapes if one["type"] in UPRIGHT] or shapes
    over = [spot for one in upright for spot in one["points"]]
    below = await unless_it_fails("the storeys below", _storeys_below(instance, stories, own, over))
    around = {"elevation": round(own.elevation, 3)}
    return around | ({"height": height} if height else {}) | ({"below": below} if below else {})


async def _storeys_below(instance: Instance, stories: Sequence[Story], own: Story, over: Sequence[Spot]) -> list[dict]:
    found: list[dict] = []
    with contextlib.suppress(TimeoutError):
        async with asyncio.timeout(BELOW_SECONDS):
            for one in reversed(storeys_under(stories, own)):
                around = await _surroundings(instance, one.index, ("Slab",))
                slabs = [leaves_of(slab) for slab in around.details.values() if slab["type"] == "Slab"]
                outlines, height = (
                    silhouettes((outline_of("Slab", slab) for slab in slabs), over),
                    storey_height(stories, one),
                )
                if outlines and height:
                    base = round(one.elevation - own.elevation, 3)
                    found.append({"base": base, "height": height, "outlines": outlines})
    return found[::-1]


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


async def _boxes_read_in_time(instance: Instance, guids: Sequence[str]) -> dict[str, Box]:
    found: dict[str, Box] = {}
    with contextlib.suppress(TimeoutError, CallFailed):
        async with asyncio.timeout(BOXES_SECONDS):
            for at in range(0, len(guids), DETAILS_AT_ONCE):
                found |= await solid_boxes(instance.archicad, guids[at : at + DETAILS_AT_ONCE])
    return found


def _owner(detail: Mapping) -> str | None:
    owner = (detail.get("details") or {}).get("ownerElementId")
    return owner["guid"].upper() if owner else None


async def _builds_of_new(instance: Instance, creations: Sequence[Creation]) -> Mapping[str, CompositeBuild]:
    named = {flattened(one.given).get("compositeId") for one in creations if one.type == "Wall" and one.place is None}
    guids = sorted(one for one in named if isinstance(one, str))
    return await unless_it_fails("the layers of a new wall", read_builds(instance, guids)) or {} if guids else {}


def _new_wall(given: Leaves, own: Story, stories: Sequence[Story], builds: Mapping[str, CompositeBuild]) -> Leaves:
    foot, above = own.elevation + given.get("zCoordinate", 0.0), given.get("relativeTopStory")
    top = next((one.elevation for one in stories if above and one.index == own.index + above), None)
    height = {} if top is None else {"height": top + given.get("topOffset", 0.0) - foot}
    return {**given, "zCoordinate": foot, **height, **faces_of_new(given, builds)}


def _drawn_where_it_goes_or_what_it_is_put_to(
    one: Creation,
    own: Story | None,
    stories: Sequence[Story],
    details: Mapping[str, dict],
    builds: Mapping[str, CompositeBuild],
) -> dict | None:
    given = one.place if one.place is not None else flattened(one.given)
    if own and one.place is None and one.type == "Wall":
        given = _new_wall(given, own, stories, builds)
    host = leaves_of(one.host) or flattened(one.host)
    if outline := outline_of(one.type, given, host):
        return _shape(None, one.type, outline, "changed", rise=_rise_of_new(one.type, given, host, own))
    if not exists(one.host):
        return None
    kind, carrier = one.host["type"], leaves_of(details.get(_owner(one.host)))
    return _shape(None, kind, outline_of(kind, host, carrier), "changed", rise=_rise_of_new(kind, host, carrier, own))


def zone_name_or_number(detail: Mapping) -> str | None:
    if detail["type"] != "Zone":
        return None
    given = (detail["details"].get(one) for one in ("name", "numberStr"))
    return next((one.strip()[:ROOM_NAME] for one in given if isinstance(one, str) and one.strip()), None)


def _rise_of_new(kind: str, given: Mapping, host: Mapping, own: Story | None) -> Rise | None:
    if own is None:
        return None
    standing = {"zCoordinate": own.elevation, "sillHeight": 0.0, "offsetFromTop": 0.0}
    return rise_of(kind, {**standing, **given}, {**standing, **host}, own.elevation)


def _shape(
    guid: str | None,
    kind: str,
    outline: Outline | None,
    role: str,
    name: str | None = None,
    rise: Rise | None = None,
) -> dict | None:
    if outline is None:
        return None
    shape = {"guid": guid, "type": kind, "points": list(outline.points), "closed": outline.closed, "role": role}
    return shape | ({"name": name} if name else {}) | (rise.drawn() if rise else {})


def _within_limits(shapes: Iterable[dict | None], room: Room) -> list[dict]:
    """The affected ones first as long as there is room, then put in the order to paint them."""
    kept: list[dict] = []
    left = room.points
    for one in filter(None, shapes):
        left -= len(one["points"])
        if left < 0 or len(kept) == room.shapes:
            break
        kept.append(one)
    depth = {kind: at for at, kind in enumerate(BACK_TO_FRONT)}
    return sorted(kept, key=lambda one: (ROLES.index(one["role"]), depth.get(one["type"], len(depth))))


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
            **({"area": one["area"]} if one.get("area") else {}),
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

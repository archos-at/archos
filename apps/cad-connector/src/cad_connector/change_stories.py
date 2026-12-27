from collections.abc import Collection, Iterator, Mapping, Sequence
from typing import Any, NamedTuple

from cad_connector.asked_elements import as_elements
from cad_connector.change_plan import Plan, PlannedStep
from cad_connector.created_elements import host_or_own_guid
from cad_connector.element_details import POINT_FIELDS, is_number
from cad_connector.element_drafts import MIRRORED, POSITION, ROTATION, SHIFT, ElementDraft
from cad_connector.instances import Instance, Story
from cad_connector.phases import phase
from cad_connector.visible_story import FLOOR_PLAN_WINDOW, StoryView, most_common_story
from cad_connector.wire import CallFailed

PLACED_BY_HEIGHT = frozenset(
    {"Wall", "Column", "Slab", "Beam", "Mesh", "Shell", "Object", "Lamp", "Morph", "Text", "Stair"}
)
SEEN_ONLY_WHERE_IT_STANDS = "CurtainWall"
DRAWINGS = frozenset(
    {"Arc", "Circle", "Hatch", "Hotspot", "Label", "Line", "Picture", "PolyLine", "Spline", "Text"}
    | {"Dimension", "RadialDimension", "LevelDimension", "AngleDimension"}
)
HEIGHTS = ("zCoordinate", "level")
HEIGHT_POINTS = ("coordinates", "basePoint")
PLACE_FIELDS = frozenset({*POINT_FIELDS, "geometry", *HEIGHTS, POSITION, SHIFT, ROTATION, MIRRORED, "floorIndex"})


class Placed(NamedTuple):
    kind: str
    named_story: int | None
    given: Mapping[str, Any]


async def show_changing_story(view: StoryView, plan: Plan, steps: Sequence[PlannedStep] | None = None) -> None:
    """A batch is one undo step, so it cannot be split: of several stories, the one with the most elements is shown."""
    with phase("view"):
        if stories := await changing_stories(view.instance, plan, steps):
            await view.show(most_common_story(stories))


async def refuse_hidden_stories(instance: Instance, plan: Plan) -> None:
    """A step that runs alone can be split, and what it puts on a hidden story has Archicad stop and ask."""
    for step in plan.steps:
        if step.rehearsed or not step.places:
            continue
        stories = set(await changing_stories(instance, plan, [step]))
        if len(stories) > 1:
            listed = ", ".join(map(str, sorted(stories)))
            raise CallFailed("invalid", f"{step.said} is for the stories {listed}. Give one step for each story.")


async def changing_stories(instance: Instance, plan: Plan, steps: Sequence[PlannedStep] | None = None) -> list[int]:
    chosen = [one for one in plan.steps if steps is None or one in steps]
    if not list(_made_moved_or_placed_anew(plan, chosen)):
        return []
    elsewhere = await _drawn_elsewhere(instance, plan, chosen)
    on_plan = [one for one in chosen if elsewhere.isdisjoint(one.touched())]
    stories = await instance.stories()
    there = {one.index for one in stories}
    found = [_story_of(one, stories) for one in _made_moved_or_placed_anew(plan, on_plan)]
    return [one for one in found if one in there]


def _made_moved_or_placed_anew(plan: Plan, steps: Sequence[PlannedStep]) -> Iterator[Placed]:
    numbers = {one.number for one in steps if not one.in_a_drawing}
    touched = {guid for one in steps for guid in one.touched()}
    anew = {host_or_own_guid(item) for one in steps if one.places_anew for item in one.items}
    for guid, one in plan.drafts.items():
        if guid in anew or (guid in touched and _changes_place(one)):
            yield Placed(one.kind, _number(one.after.get("floorIndex")), one.after)
    for one in plan.creations:
        if one.step in numbers:
            yield Placed(one.type, one.story, one.place or one.given)


async def _drawn_elsewhere(instance: Instance, plan: Plan, steps: Sequence[PlannedStep]) -> set[str]:
    """A line in a section names a story too, but Archicad changes it only while that section is open."""
    touched = {guid for one in steps for guid in one.touched()}
    drawn = [guid for guid, one in plan.drafts.items() if guid in touched and one.kind in DRAWINGS]
    if not drawn:
        return set()
    answer = await instance.archicad.call("app_get_containing_databases", {"elements": as_elements(drawn)})
    windows = [one.get("windowType", FLOOR_PLAN_WINDOW) for one in answer["databases"]]
    return {guid for guid, window in zip(drawn, windows, strict=True) if window != FLOOR_PLAN_WINDOW}


def _changes_place(draft: ElementDraft) -> bool:
    return any(one.path.split(".")[0] in PLACE_FIELDS for one in draft.changes())


def _story_of(placed: Placed, stories: Collection[Story]) -> int | None:
    by_height = placed.named_story is None and placed.kind in PLACED_BY_HEIGHT
    if placed.kind != SEEN_ONLY_WHERE_IT_STANDS and not by_height:
        return placed.named_story
    height = _height(placed.given)
    below = [one for one in stories if one.elevation <= height]
    if below:
        return max(below, key=lambda one: one.elevation).index
    return min(stories, key=lambda one: one.elevation).index if stories else None


def _height(given: Mapping[str, Any]) -> float:
    points = [point for name in HEIGHT_POINTS if isinstance(point := given.get(name), dict)]
    found = [*(given.get(name) for name in HEIGHTS), *(point.get("z") for point in points)]
    return next((one for one in found if is_number(one)), 0.0)


def _number(value: Any) -> int | None:
    return int(value) if is_number(value) else None

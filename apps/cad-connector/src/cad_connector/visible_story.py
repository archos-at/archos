import logging
from collections import Counter
from collections.abc import AsyncIterator, Collection, Iterable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

from cad_connector.archicad_port import waiting_for_the_person
from cad_connector.change_plan import Plan, PlannedStep
from cad_connector.element_details import POINT_FIELDS, is_number
from cad_connector.element_drafts import MIRRORED, POSITION, ROTATION, SHIFT, ElementDraft
from cad_connector.instances import Instance, Story
from cad_connector.phases import phase
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
FLOOR_PLAN_WINDOW, MODEL_WINDOW = "FloorPlan", "3DModel"
PLACED_BY_HEIGHT = frozenset(
    {"Wall", "Column", "Slab", "Beam", "Mesh", "Shell", "Object", "Lamp", "Morph", "Text", "Stair"}
)
SEEN_ONLY_WHERE_IT_STANDS = "CurtainWall"
HEIGHTS = ("zCoordinate", "level")
HEIGHT_POINTS = ("coordinates", "basePoint")
PLACE_FIELDS = frozenset({*POINT_FIELDS, *HEIGHTS, POSITION, SHIFT, ROTATION, MIRRORED, "floorIndex"})


@dataclass(frozen=True)
class View:
    window: str
    database: dict | None
    story: int

    @classmethod
    def of_story(cls, story: int) -> "View":
        return cls(FLOOR_PLAN_WINDOW, None, story)

    @property
    def is_floor_plan(self) -> bool:
        return self.window == FLOOR_PLAN_WINDOW

    @property
    def is_model(self) -> bool:
        return self.window == MODEL_WINDOW

    @property
    def ways_back(self) -> "tuple[View, ...]":
        return (self,) if self.is_floor_plan or self.is_model else (self, View(MODEL_WINDOW, None, self.story))

    def shows(self, story: int) -> bool:
        return self.is_floor_plan and self.story == story

    def as_params(self) -> dict[str, Any]:
        if self.is_floor_plan:
            return {"windowType": FLOOR_PLAN_WINDOW, "storyIndex": self.story}
        if self.is_model:
            return {"windowType": MODEL_WINDOW}
        return {"windowType": self.window} | ({"databaseId": self.database} if self.database else {})


@dataclass
class StoryView:
    """What the person sees, brought to the story something is put on: on a hidden one Archicad stops and asks."""

    instance: Instance
    before: View | None = None
    now: View | None = None
    may_stay: bool = False

    async def look(self) -> View | None:
        try:
            window = await self.instance.archicad.call("app_get_current_window_type")
            stories = await self.instance.archicad.call("project_get_stories")
        except CallFailed as error:
            log.warning("The view of Archicad could not be read: %s", error.code)
            return None
        kind = window["currentWindowType"]
        return View(kind, None if kind == FLOOR_PLAN_WINDOW else window.get("databaseId"), stories["actStory"])

    @property
    def is_elsewhere(self) -> bool:
        return self.now is not None and not self.now.is_floor_plan

    async def show(self, story: int) -> None:
        seen = await self.look()
        if seen is not None and seen != self.now:
            self.before = self.now = seen
        wanted = View.of_story(story)
        if (seen is None or not seen.shows(story)) and await self.open(wanted):
            self.now = wanted

    async def give_back(self) -> None:
        if self.before is None or self.now is None or self.now == self.before:
            return
        if self.may_stay and self.before.is_floor_plan:
            return
        seen = await self.look()
        if seen is not None and seen.shows(self.now.story):
            await self.reopen(self.before)

    async def reopen(self, view: View) -> None:
        for one in view.ways_back:
            if await self.open(one):
                return

    async def open(self, view: View) -> bool:
        try:
            result = await self.instance.archicad.call("app_change_window", view.as_params())
        except CallFailed as error:
            log.warning("Archicad did not change the view: %s", error.code)
            return False
        if not result["success"]:
            log.warning("Archicad did not change the view: %s", result["error"]["message"])
        return result["success"]


@asynccontextmanager
async def story_view(instance: Instance) -> AsyncIterator[StoryView]:
    view = StoryView(instance)
    try:
        yield view
    finally:
        with waiting_for_the_person(None), phase("view back"):
            await view.give_back()


@asynccontextmanager
async def same_view(instance: Instance) -> AsyncIterator[None]:
    view = StoryView(instance)
    before = await view.look()
    try:
        yield
    finally:
        if before is not None and await view.look() != before:
            await view.reopen(before)


async def show_changing_story(view: StoryView, plan: Plan, steps: Sequence[PlannedStep] | None = None) -> None:
    """A batch is one undo step, so it cannot be split: of several stories, the one with the most elements is shown."""
    with phase("view"):
        stories = await changing_stories(view.instance, plan)
        shown = stories if steps is None else await changing_stories(view.instance, plan, steps)
        if shown:
            await view.show(most_common_story(shown))
    view.may_stay = len(set(stories)) == 1


async def refuse_hidden_stories(instance: Instance, plan: Plan) -> None:
    """A step that runs alone can be split, and what it makes on a hidden story has Archicad stop and ask."""
    for step in plan.steps:
        if step.rehearsed or step.action != "create":
            continue
        stories = set(await changing_stories(instance, plan, [step]))
        if len(stories) > 1:
            listed = ", ".join(map(str, sorted(stories)))
            raise CallFailed("invalid", f"{step.said} is for the stories {listed}. Give one step for each story.")


def most_common_story(stories: Iterable[int]) -> int:
    return Counter(stories).most_common(1)[0][0]


async def changing_stories(instance: Instance, plan: Plan, steps: Sequence[PlannedStep] | None = None) -> list[int]:
    numbers = {one.number for one in plan.steps if steps is None or one in steps}
    touched = {guid for one in plan.steps if one.number in numbers for guid in one.touched()}
    creations = [one for one in plan.creations if one.step in numbers]
    moved = [one for guid, one in plan.drafts.items() if guid in touched and _changes_place(one)]
    if not creations and not moved:
        return []
    stories = await instance.stories()
    found = [
        *(_story_of(one.kind, _number(one.after.get("floorIndex")), one.after, stories) for one in moved),
        *(_story_of(one.type, one.story, one.place or one.given, stories) for one in creations),
    ]
    there = {one.index for one in stories}
    return [one for one in found if one in there]


def _changes_place(draft: ElementDraft) -> bool:
    return any(one.path.split(".")[0] in PLACE_FIELDS for one in draft.changes())


def _story_of(kind: str, told: int | None, given: Mapping[str, Any], stories: Collection[Story]) -> int | None:
    if kind != SEEN_ONLY_WHERE_IT_STANDS and (told is not None or kind not in PLACED_BY_HEIGHT):
        return told
    height = _height(given)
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

import logging
from collections import Counter
from collections.abc import AsyncIterator, Iterable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

from cad_connector.archicad_port import waiting_for_the_person
from cad_connector.instances import Instance
from cad_connector.persons_selection import select_again, selected
from cad_connector.phases import phase
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
FLOOR_PLAN_WINDOW, MODEL_WINDOW = "FloorPlan", "3DModel"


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
    def place(self) -> tuple:
        """What has to be open for it: only the floor plan has a story, and there is one 3D window."""
        return self.window, None if self.is_model else self.database, self.story if self.is_floor_plan else None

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
    chosen: Sequence[str] = ()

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
            self.chosen = await selected(self.instance)
        wanted = View.of_story(story)
        if (seen is None or not seen.shows(story)) and await self.open(wanted):
            self.now = wanted

    async def give_back(self) -> None:
        if self.before is None or self.now is None or self.now == self.before:
            return
        seen = await self.look()
        if seen is not None and seen.shows(self.now.story):
            await self.reopen(self.before)
            await select_again(self.instance, self.chosen, but_only_over=())

    async def reopen(self, view: View) -> bool:
        """Behind the 3D window the floor plan stands on a story too, where the person left it."""
        if view.is_model:
            await self.open(View.of_story(view.story))
        for one in view.ways_back:
            if await self.open(one):
                return True
        return False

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
    await instance.sight.notice(view)
    try:
        yield view
    finally:
        with waiting_for_the_person(None), phase("view back"):
            await view.give_back()


@asynccontextmanager
async def same_view(instance: Instance) -> AsyncIterator[None]:
    view = StoryView(instance)
    await instance.sight.notice(view)
    before = await view.look()
    try:
        yield
    finally:
        if before is not None and await view.look() != before:
            await view.reopen(before)


def most_common_story(stories: Iterable[int]) -> int:
    return Counter(stories).most_common(1)[0][0]

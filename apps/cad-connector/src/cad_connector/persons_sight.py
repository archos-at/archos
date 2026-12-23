from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from cad_connector.wire import CallFailed

if TYPE_CHECKING:
    from cad_connector.instances import Instance
    from cad_connector.visible_story import StoryView, View

SAME_PLACE = 0.01


@dataclass(frozen=True)
class Sight:
    view: "View"
    zoom: Mapping[str, float] | None = None

    def is_same(self, other: "Sight | None") -> bool:
        if other is None or self.view.window != other.view.window:
            return False
        if not self.view.is_floor_plan or self.zoom is None or other.zoom is None:
            return not self.view.is_floor_plan or self.view == other.view
        near = all(abs(self.zoom[side] - other.zoom[side]) <= SAME_PLACE for side in self.zoom)
        return self.view.story == other.view.story and near


@dataclass
class PersonsSight:
    """What the person looked at and had selected before something was shown to them, until they move themselves."""

    before: Sight | None = None
    ours: Sight | None = None
    selected: tuple[str, ...] = ()
    chosen: tuple[str, ...] = ()

    async def leave(self, story_view: "StoryView") -> None:
        now = await _sight(story_view)
        if now is not None and not (self.before and now.is_same(self.ours)):
            self.before = now
            self.chosen = await _whole_selection(story_view.instance)

    async def arrive(self, story_view: "StoryView") -> None:
        self.ours = await _sight(story_view)

    async def give_back(self, story_view: "StoryView") -> None:
        before, ours = self.before, self.ours
        self.before = self.ours = None
        now = await _sight(story_view) if before and ours else None
        if before is None or now is None or not now.is_same(ours) or now.is_same(before):
            return
        if now.view != before.view:
            if not await story_view.open(before.view):
                return
            await self._choose_again(story_view.instance)
        if before.zoom is not None:
            await story_view.instance.archicad.call("navigator_set_zoom", {"zoomBox": dict(before.zoom)})

    async def _choose_again(self, instance: "Instance") -> None:
        count, _ = await instance.read_selection()
        if self.chosen and not count:
            await _change_selection(instance, "addElementsToSelection", self.chosen)

    async def select(self, instance: "Instance", guids: Collection[str]) -> None:
        """A surface drawn over a room hides its colour; a selection lies above everything, in a colour of its own."""
        count, _ = await instance.read_selection()
        if count or not guids:
            return
        self.selected = tuple(guids)
        await _change_selection(instance, "addElementsToSelection", guids)

    async def release(self, instance: "Instance") -> None:
        if ours := self.selected:
            self.selected = ()
            await _change_selection(instance, "removeElementsFromSelection", ours)

    def is_ours(self, guids: Collection[str]) -> bool:
        return bool(self.selected) and {*guids} <= {*self.selected}


async def _sight(story_view: "StoryView") -> Sight | None:
    view = await story_view.look()
    if view is None or not view.is_floor_plan:
        return view and Sight(view)
    try:
        answer = await story_view.instance.archicad.call("navigator_get_view2_d_transformations", {})
    except CallFailed as error:
        if error.code not in ("archicad", "refused", "invalid"):
            raise
        return Sight(view)
    found: Any = next((one.get("zoom") for one in answer.get("transformations", ())), None)
    return Sight(view, found)


async def _whole_selection(instance: "Instance") -> tuple[str, ...]:
    count, guids = await instance.read_selection()
    return guids if count == len(guids) else ()


async def _change_selection(instance: "Instance", how: str, guids: Collection[str]) -> None:
    elements = [{"elementId": {"guid": one}} for one in guids]
    await instance.archicad.call("elements_change_selection_of_elements", {how: elements})

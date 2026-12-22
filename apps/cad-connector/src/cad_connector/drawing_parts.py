import math
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any, Protocol

from pydantic import ValidationError

from cad_connector.element_reads import as_elements
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, ChangeRow, Guid, Step, Wire

DETAIL_FIELDS = ["elementId", "type", "id", "floorIndex", "layerIndex", "details"]
AUTOTEXT = re.compile(r"<[^<>\s][^<>]*>")


class ElementRef(Wire):
    guid: Guid


class Point(Wire):
    x: float
    y: float

    def along(self, direction: "Point") -> float:
        return (self.x * direction.x + self.y * direction.y) / math.hypot(direction.x, direction.y)


@dataclass(frozen=True)
class Missed:
    guid: str | None
    field: str
    message: str

    def as_result(self) -> dict:
        return {"guid": self.guid, "field": self.field, "message": self.message}


@dataclass
class Measured:
    rows: list[ChangeRow] = field(default_factory=list)
    missed: list[Missed] = field(default_factory=list)
    also_changed: list[ChangeRow] = field(default_factory=list)
    inverse: list[dict] = field(default_factory=list)

    def take(self, row: ChangeRow, wrong: str | None) -> None:
        self.rows.append(row)
        if wrong is not None:
            self.missed.append(Missed(row.guid, row.field, wrong))

    @property
    def nothing_happened(self) -> bool:
        return len(self.missed) == len(self.rows) and not self.inverse and not self.also_changed


@dataclass(frozen=True)
class Sent:
    answer: dict | None
    message: str | None

    def problem(self, results: str, at: int) -> str | None:
        if self.answer is None:
            return self.message
        items = self.answer.get(results)
        item = items[at] if isinstance(items, list) and at < len(items) else self.answer
        return item["error"]["message"] if "error" in item else None

    def created_guid(self, at: int) -> str | None:
        items = (self.answer or {}).get("elements", [])
        return items[at]["elementId"]["guid"].upper() if at < len(items) and "elementId" in items[at] else None


@dataclass(frozen=True)
class StoryCall:
    """What is written with one call, and the story Archicad has to show meanwhile."""

    params: dict
    story: int | None = None


@dataclass(frozen=True)
class Place:
    call: int
    item: int


def calls_by_story(
    items: Sequence[tuple[int, dict]], params: Callable[[list[dict]], dict]
) -> tuple[list[StoryCall], list[Place]]:
    stories = list(dict.fromkeys(story for story, _ in items))
    grouped: list[list[dict]] = [[] for _ in stories]
    places = []
    for story, item in items:
        call = stories.index(story)
        places.append(Place(call, len(grouped[call])))
        grouped[call].append(item)
    return [StoryCall(params(some), story) for story, some in zip(stories, grouped, strict=True)], places


class DrawingChange(Protocol):
    command: str
    undo_step: str | None
    calls: list[StoryCall]
    rows: list[ChangeRow]
    unchanged: int
    seen: Any
    creates: bool
    needs_floor_plan: bool

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured: ...


def given_params[Given: Wire](model: type[Given], steps: Sequence[Step]) -> list[Given]:
    return [_given(model, number, one) for number, one in enumerate(steps, start=1)]


def _given[Given: Wire](model: type[Given], number: int, step: Step) -> Given:
    try:
        return model.model_validate(step.params)
    except ValidationError as error:
        found = error.errors(include_input=False, include_url=False)[:5]
        said = "; ".join(f"{'.'.join(map(str, one['loc'])) or 'params'}: {one['msg']}" for one in found)
        shown = "Only what a preview can show and a second look can check is accepted here."
        raise CallFailed("invalid", f"Step {number}, {step.command}: {said}. {shown}") from error


async def read_details(instance: Instance, guids: Sequence[str]) -> dict[str, dict]:
    if not guids:
        return {}
    asked = {"elements": as_elements(guids), "fields": DETAIL_FIELDS}
    answer = await instance.archicad.everything("elements_get_details_of_elements", asked, "detailsOfElements")
    found = zip(guids, answer["detailsOfElements"], strict=True)
    return {guid: one for guid, one in found if "error" not in one}


async def check_layers(instance: Instance, wanted: Sequence[int | None]) -> None:
    given = {one for one in wanted if one is not None}
    if given and (unknown := given - (await layer_names(instance)).keys()):
        raise CallFailed("invalid", f"There is no layer with the index {min(unknown)}.")


async def check_favorites(instance: Instance, element_type: str, wanted: Sequence[str | None]) -> None:
    given = {one for one in wanted if one is not None}
    if not given:
        return
    answer = await instance.archicad.call("favorites_get_favorites_by_type", {"elementType": element_type})
    known = answer.get("favorites", [])
    if unknown := given - set(known):
        listed = ", ".join(known[:30]) or "none"
        raise CallFailed("invalid", f"There is no {element_type} favorite {min(unknown)}. There are: {listed}.")


async def layer_names(instance: Instance) -> dict[int, str]:
    answer = await instance.archicad.call("attributes_get_attributes_by_type", {"attributeType": "Layer"})
    return {one["index"]: one["name"] for one in answer["attributes"]}


def refuse_repeated(guids: Sequence[str], what: str) -> None:
    if repeated := {one for one in guids if guids.count(one) > 1}:
        raise CallFailed("invalid", f"{what} {min(repeated)} is named twice.")


def normal_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")

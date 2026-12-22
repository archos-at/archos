import itertools
from collections.abc import Sequence
from dataclasses import dataclass
from typing import ClassVar, Literal

from pydantic import Field

from cad_connector.drawing_parts import (
    ElementRef,
    Measured,
    Place,
    Point,
    Sent,
    StoryCall,
    calls_by_story,
    check_favorites,
    check_layers,
    given_params,
    refuse_repeated,
)
from cad_connector.element_reads import as_elements, read_rows
from cad_connector.instances import Instance
from cad_connector.wire import PROPERTY_VALUES, CallFailed, ChangeRow, ElementRow, Step, Wire

DIMENSION_TEXT, DIMENSION_CHAIN = "dimensionText", "dimensionChain"
MEASURED_VALUE, CUSTOM_TEXT = "MeasuredValue", "CustomText"
SAME_LENGTH = 0.001


class WitnessText(Wire):
    index: int = Field(ge=0)
    content: Literal["MeasuredValue", "CustomText"]
    custom_text: str | None = Field(None, min_length=1, max_length=200)


class DimensionTexts(Wire):
    element_id: ElementRef
    witness_point_texts: list[WitnessText] = Field(min_length=1)


class RewrittenTexts(Wire):
    dimensions_with_details: list[DimensionTexts] = Field(min_length=1, max_length=PROPERTY_VALUES)


class WitnessPoint(Wire):
    coordinate: Point
    element_id: ElementRef | None = None
    line: bool | None = None
    in_index: int | None = None
    special: int | None = None
    node_type: int | None = None
    node_status: int | None = None
    node_id: int | None = Field(None, ge=0)


class NewDimension(Wire):
    reference_point: Point
    direction: Point
    witness_points: list[WitnessPoint] = Field(min_length=2, max_length=200)
    floor_index: int
    favorite_name: str | None = Field(None, min_length=1)
    layer_index: int | None = Field(None, ge=1)


class NewDimensions(Wire):
    dimensions_data: list[NewDimension] = Field(min_length=1, max_length=PROPERTY_VALUES)


async def read_dimensions(instance: Instance, guids: Sequence[str]) -> dict[str, dict]:
    if not guids:
        return {}
    asked = {"elements": as_elements(guids)}
    answer = await instance.archicad.everything("elements_get_dimension_data", asked, "dimensionsData")
    found = zip(guids, answer["dimensionsData"], strict=True)
    return {guid: one for guid, one in found if "error" not in one}


def chain(dimension: dict) -> list[float]:
    return [round(one["dimensionValue"], 4) for one in dimension["witnessPoints"][1:]]


def shown_text(point: dict) -> str | float:
    return point["customText"] if point["content"] == CUSTOM_TEXT else round(point["dimensionValue"], 4)


@dataclass(frozen=True)
class RewrittenDimensions:
    calls: list[StoryCall]
    places: list[Place]
    rows: list[ChangeRow]
    points: list[WitnessText]
    unchanged: int
    seen: dict[str, dict]
    given: ClassVar[type[Wire]] = RewrittenTexts
    command: str = "elements_modify_associative_dimensions"
    undo_step: str = "Modify Associative Dimensions"
    creates: bool = False
    needs_floor_plan: bool = False

    @classmethod
    async def plan(cls, instance: Instance, steps: Sequence[Step]) -> "RewrittenDimensions":
        wanted = [one for given in given_params(RewrittenTexts, steps) for one in given.dimensions_with_details]
        guids = [one.element_id.guid for one in wanted]
        refuse_repeated(guids, "Dimension")
        known = {one.guid: one for one in await read_rows(instance, guids)}
        seen = await read_dimensions(instance, guids)
        items, rows, points, unchanged = [], [], [], 0
        for one in wanted:
            guid = one.element_id.guid
            changing = [text for text in one.witness_point_texts if _changes(guid, seen.get(guid), text)]
            unchanged += len(one.witness_point_texts) - len(changing)
            for text in changing:
                rows.append(_text_row(known[guid], seen[guid]["witnessPoints"][text.index], text))
                points.append(text)
            if changing:
                texts = [text.model_dump(by_alias=True, exclude_none=True) for text in changing]
                items.append((known[guid].story, {"elementId": {"guid": guid}, "witnessPointTexts": texts}))
        calls, places = calls_by_story(items, lambda some: {"dimensionsWithDetails": some})
        return cls(calls, places, rows, points, unchanged, seen)

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured:
        guids = list(dict.fromkeys(one.guid for one in self.rows))
        now, place_of = await read_dimensions(instance, guids), dict(zip(guids, self.places, strict=True))
        measured, back = Measured(), {}
        for row, text in zip(self.rows, self.points, strict=True):
            place = place_of[row.guid]
            refused = sent[place.call].problem("executionResults", place.item)
            if row.guid not in now:
                measured.take(row, refused or "The dimension is no longer there.")
                continue
            before = self.seen[row.guid]["witnessPoints"][text.index]
            point = now[row.guid]["witnessPoints"][text.index]
            shown = shown_text(point)
            wrong = None if _is_written(point, text) else refused or f"The dimension shows: {shown}"
            measured.take(row.model_copy(update={"after": row.after if wrong else shown}), wrong)
            if (point["content"], point["customText"]) != (before["content"], before["customText"]):
                back.setdefault(row.guid, []).append(_as_written(text.index, before))
        for guid in now:
            if chain(now[guid]) != chain(self.seen[guid]):
                row = next(one for one in self.rows if one.guid == guid)
                values = {"before": chain(self.seen[guid]), "after": chain(now[guid])}
                changed = {"action": "modify", "field": DIMENSION_CHAIN, **values}
                measured.also_changed.append(row.model_copy(update=changed))
        if back:
            items = [{"elementId": {"guid": guid}, "witnessPointTexts": texts} for guid, texts in back.items()]
            measured.inverse = [{"command": self.command, "params": {"dimensionsWithDetails": items}}]
        return measured


@dataclass(frozen=True)
class PlacedDimensions:
    calls: list[StoryCall]
    places: list[Place]
    rows: list[ChangeRow]
    wanted: list[NewDimension]
    seen: list[dict]
    unchanged: int = 0
    given: ClassVar[type[Wire]] = NewDimensions
    command: str = "elements_create_associative_dimensions"
    undo_step: str = "Create Associative Dimensions"
    creates: bool = True
    needs_floor_plan: bool = True

    @classmethod
    async def plan(cls, instance: Instance, steps: Sequence[Step]) -> "PlacedDimensions":
        wanted = [one for given in given_params(NewDimensions, steps) for one in given.dimensions_data]
        await check_favorites(instance, "Dimension", [one.favorite_name for one in wanted])
        await check_layers(instance, [one.layer_index for one in wanted])
        stories = {one.index for one in await instance.stories()}
        if unknown := {one.floor_index for one in wanted} - stories:
            raise CallFailed("invalid", f"There is no story {min(unknown)}.")
        attached = [point.element_id.guid for one in wanted for point in one.witness_points if point.element_id]
        there = await read_rows(instance, list(dict.fromkeys(attached)))
        if gone := set(attached) - {one.guid for one in there}:
            raise CallFailed("invalid", f"Element {min(gone)} is not in the model.")
        rows = [_new_dimension_row(one) for one in wanted]
        items = [(one.floor_index, one.model_dump(by_alias=True, exclude_none=True)) for one in wanted]
        calls, places = calls_by_story(items, lambda some: {"dimensionsData": some})
        return cls(calls, places, rows, wanted, [one.model_dump() for one in there])

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured:
        created = [sent[one.call].created_guid(one.item) for one in self.places]
        there = await read_dimensions(instance, [guid for guid in created if guid])
        story_of = {one.guid: one.story for one in await read_rows(instance, list(there))}
        measured = Measured()
        for row, place, guid, wanted in zip(self.rows, self.places, created, self.wanted, strict=True):
            dimension = there.get(guid)
            if dimension is None:
                measured.take(row, sent[place.call].problem("elements", place.item) or "The dimension is not there.")
                continue
            shown = row.model_copy(update={"guid": guid, "after": chain(dimension)})
            elsewhere = None if story_of.get(guid) == row.story else "The new dimension is on another story."
            measured.take(shown, elsewhere or _off(row.after, wanted, dimension))
        if there:
            measured.inverse = [{"command": "elements_delete_elements", "params": {"elements": as_elements(there)}}]
        return measured


def _changes(guid: str, dimension: dict | None, wanted: WitnessText) -> bool:
    if dimension is None:
        raise CallFailed("invalid", f"Element {guid} is not a linear dimension on the floor plan.")
    if wanted.index >= len(dimension["witnessPoints"]):
        raise CallFailed("invalid", f"Dimension {guid} has no witness point {wanted.index}.")
    if (wanted.content == CUSTOM_TEXT) != (wanted.custom_text is not None):
        raise CallFailed("invalid", f"Give customText with the content {CUSTOM_TEXT}, and only with it.")
    return not _is_written(dimension["witnessPoints"][wanted.index], wanted)


def _is_written(point: dict, wanted: WitnessText) -> bool:
    if point["content"] != wanted.content:
        return False
    return wanted.content == MEASURED_VALUE or point["customText"] == wanted.custom_text


def _as_written(index: int, point: dict) -> dict:
    custom = {"customText": point["customText"]} if point["content"] == CUSTOM_TEXT else {}
    return {"index": index, "content": point["content"], **custom}


def _text_row(known: ElementRow, point: dict, wanted: WitnessText) -> ChangeRow:
    after = wanted.custom_text if wanted.content == CUSTOM_TEXT else round(point["dimensionValue"], 4)
    return ChangeRow(
        guid=known.guid,
        type=known.type,
        element_id=known.element_id,
        story=known.story,
        action="set",
        field=DIMENSION_TEXT,
        before=shown_text(point),
        after=after,
    )


def _new_dimension_row(wanted: NewDimension) -> ChangeRow:
    if wanted.direction.x == wanted.direction.y == 0:
        raise CallFailed("invalid", "The direction of a dimension has no length.")
    places = [one.coordinate.along(wanted.direction) for one in wanted.witness_points]
    lengths = [round(after - before, 4) for before, after in itertools.pairwise(places)]
    if min(lengths) < SAME_LENGTH:
        raise CallFailed("invalid", "List the points of a dimension in its direction, each at another place.")
    return ChangeRow(
        guid=None,
        type="Dimension",
        element_id=None,
        story=wanted.floor_index,
        action="create",
        field=DIMENSION_CHAIN,
        after=lengths,
    )


def _off(lengths: list[float], wanted: NewDimension, dimension: dict) -> str | None:
    measured = chain(dimension)
    if len(measured) != len(lengths) or any(
        abs(one - other) > SAME_LENGTH for one, other in zip(measured, lengths, strict=True)
    ):
        return f"The new dimension measures {measured}."
    for number, (point, found) in enumerate(zip(wanted.witness_points, dimension["witnessPoints"], strict=True), 1):
        base = found.get("baseElementId", {}).get("guid", "").upper()
        if point.element_id and base != point.element_id.guid:
            return f"Point {number} of the new dimension does not follow its element."
    return None

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, ClassVar

from pydantic import Field

from cad_connector.drawing_parts import (
    AUTOTEXT,
    ElementRef,
    Measured,
    Place,
    Sent,
    StoryCall,
    calls_by_story,
    check_favorites,
    check_layers,
    given_params,
    normal_text,
    read_details,
    refuse_repeated,
)
from cad_connector.element_reads import FLOOR_PLAN, as_elements, read_rows
from cad_connector.instances import Instance
from cad_connector.wire import PROPERTY_VALUES, CallFailed, ChangeRow, ElementRow, Step, Wire

LABEL_TEXT, LABEL_FAVORITE = "labelText", "labelFavorite"
LABEL_POSITION, LABEL_STYLE, LABEL_LAYER = "labelPosition", "labelStyle", "labelLayer"
TEXT_CHARACTERS = 2000
FOLLOWS_THE_TEXT = ("boxWidth", "boxHeight", "lineCount")
FOLLOWS = (
    "shows a value of the model ({}), so it follows the model by itself. "
    "Change the value on the element, give a text that names a value again, "
    "or set stopsFollowing to true to write a fixed text in its place."
)


class LabelText(Wire):
    element_id: ElementRef
    text: str = Field(min_length=1, max_length=TEXT_CHARACTERS)
    stops_following: bool = False


class LabelTexts(Wire):
    labels_with_details: list[LabelText] = Field(min_length=1, max_length=PROPERTY_VALUES)


class NewLabel(Wire):
    parent_element_id: ElementRef
    text: str | None = Field(None, min_length=1, max_length=TEXT_CHARACTERS)
    favorite_name: str | None = Field(None, min_length=1)
    layer_index: int | None = Field(None, ge=1)


class NewLabels(Wire):
    labels_data: list[NewLabel] = Field(min_length=1, max_length=PROPERTY_VALUES)


@dataclass(frozen=True)
class RewrittenLabels:
    calls: list[StoryCall]
    places: list[Place]
    rows: list[ChangeRow]
    unchanged: int
    seen: dict[str, dict]
    given: ClassVar[type[Wire]] = LabelTexts
    command: str = "elements_modify_labels"
    undo_step: str = "ModifyLabels"
    creates: bool = False
    needs_floor_plan: bool = False

    @classmethod
    async def plan(cls, instance: Instance, steps: Sequence[Step]) -> "RewrittenLabels":
        wanted = [one for given in given_params(LabelTexts, steps) for one in given.labels_with_details]
        guids = [one.element_id.guid for one in wanted]
        refuse_repeated(guids, "Label")
        seen = await read_details(instance, guids)
        owners = await _owners(instance, seen)
        items, rows = [], []
        for one in wanted:
            guid, text = one.element_id.guid, normal_text(one.text)
            label = _text_label(guid, seen)
            if text == raw_text(label["details"]):
                continue
            item = {"elementId": {"guid": guid}, "runs": [_restyled(guid, label["details"], one)]}
            items.append((int(label["floorIndex"]), item))
            rows.append(_label_row(guid, label, owners, LABEL_TEXT, label["details"]["text"], text))
        calls, places = calls_by_story(items, lambda some: {"labelsWithDetails": some})
        return cls(calls, places, rows, len(wanted) - len(rows), seen)

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured:
        now = await read_details(instance, [one.guid for one in self.rows])
        measured, back = Measured(), []
        for row, place in zip(self.rows, self.places, strict=True):
            before, after = self.seen[row.guid], now.get(row.guid)
            refused = sent[place.call].problem("executionResults", place.item)
            if after is None:
                measured.take(row, refused or "The label is no longer there.")
                continue
            raw = raw_text(after["details"])
            wrong = None if raw == row.after else refused or f"The label shows: {after['details'].get('text')}"
            shown = row.after if wrong else after["details"]["text"]
            measured.take(row.model_copy(update={"after": shown}), wrong)
            measured.also_changed.extend(_moved_along(row, before, after))
            if raw != (text := raw_text(before["details"])):
                back.append(_take_back(row.guid, text, before["details"], after["details"]))
        if back:
            measured.inverse = [{"command": self.command, "params": {"labelsWithDetails": back}}]
        return measured


@dataclass(frozen=True)
class PlacedLabels:
    calls: list[StoryCall]
    places: list[Place]
    rows: list[ChangeRow]
    seen: dict[str, dict]
    unchanged: int = 0
    given: ClassVar[type[Wire]] = NewLabels
    command: str = "elements_create_labels"
    undo_step: str = "Create Label"
    creates: bool = True
    needs_floor_plan: bool = False

    @classmethod
    async def plan(cls, instance: Instance, steps: Sequence[Step]) -> "PlacedLabels":
        wanted = [one for given in given_params(NewLabels, steps) for one in given.labels_data]
        if any(one.text is None and one.favorite_name is None for one in wanted):
            raise CallFailed("invalid", "A new label needs a text or a favorite; the tool's last setting is a guess.")
        await check_favorites(instance, "Label", [one.favorite_name for one in wanted])
        await check_layers(instance, [one.layer_index for one in wanted])
        guids = list(dict.fromkeys(one.parent_element_id.guid for one in wanted))
        parents = {one.guid: one for one in await read_rows(instance, guids)}
        rows, items = [], []
        for one in wanted:
            parent = parents.get(one.parent_element_id.guid)
            if parent is None or parent.story is None:
                raise CallFailed("invalid", f"Element {one.parent_element_id.guid} is not on the floor plan.")
            text = normal_text(one.text) if one.text else None
            named = {"field": LABEL_TEXT, "after": text} if text else _from_favorite(one)
            rows.append(_new_label_row(parent, parent.guid, **named))
            items.append((parent.story, one.model_dump(by_alias=True, exclude_none=True)))
        calls, places = calls_by_story(items, lambda some: {"labelsData": some, **FLOOR_PLAN[0]})
        return cls(calls, places, rows, await read_details(instance, guids))

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured:
        created = [sent[one.call].created_guid(one.item) for one in self.places]
        there = await read_details(instance, [guid for guid in created if guid])
        measured = Measured()
        for row, place, guid in zip(self.rows, self.places, created, strict=True):
            label = there.get(guid)
            if label is None:
                wrong = sent[place.call].problem("elements", place.item) or "The label is not there."
                measured.take(row.model_copy(update={"guid": None}), wrong)
                continue
            wrong = _misplaced(row, label)
            text = label["details"].get("text")
            shown = {"guid": guid, "after": text if row.field == LABEL_TEXT and text else row.after}
            measured.take(row.model_copy(update=shown), wrong)
        if there:
            measured.inverse = [{"command": "elements_delete_elements", "params": {"elements": as_elements(there)}}]
        return measured


def raw_text(details: dict) -> str | None:
    raw = details.get("rawText")
    return None if raw is None else normal_text(raw)


def shows_model_values(details: dict) -> bool:
    return raw_text(details) != normal_text(details.get("text", ""))


def _text_label(guid: str, seen: dict[str, dict]) -> dict:
    label = seen.get(guid)
    if label is None or label["type"] != "Label":
        raise CallFailed("invalid", f"Element {guid} is not a label on the floor plan.")
    if label["details"]["labelClass"] != "Text":
        raise CallFailed("invalid", f"Label {guid} is drawn by a library part, so it follows its element by itself.")
    return label


def _take_back(guid: str, text: str, before: dict, after: dict) -> dict:
    stops = {"stopsFollowing": True} if shows_model_values(after) and not shows_model_values(before) else {}
    return {"elementId": {"guid": guid}, "text": text, **stops}


def _restyled(guid: str, details: dict, wanted: LabelText) -> dict:
    raw, text = raw_text(details), normal_text(wanted.text)
    if raw is None:
        raise CallFailed("invalid", f"Archicad does not tell whether label {guid} shows a value of the model.")
    if shows_model_values(details) and not wanted.stops_following and not AUTOTEXT.search(text):
        raise CallFailed("invalid", f"Label {guid} {FOLLOWS.format(normal_text(details['text']).strip())}")
    styles = [{key: value for key, value in run.items() if key != "text"} for run in details.get("runs", [])]
    if any(one != styles[0] for one in styles[1:]):
        raise CallFailed("invalid", f"Label {guid} mixes text styles, which a new text would lose.")
    if len(details.get("lines", [])) > normal_text(details["text"]).count("\n") + 1:
        raise CallFailed("invalid", f"Label {guid} wraps its text at a width, which a new text would lose.")
    return {**(styles[0] if styles else {}), "text": text}


async def _owners(instance: Instance, labels: dict[str, dict]) -> dict[str, ElementRow]:
    owners = {guid for one in labels.values() if (guid := owner_guid(one["details"]))}
    return {one.guid: one for one in await read_rows(instance, sorted(owners))}


def owner_guid(details: dict) -> str | None:
    owner = details.get("ownerElementId")
    return owner["guid"].upper() if owner else None


def _label_row(guid: str, label: dict, owners: dict[str, ElementRow], field: str, before: Any, after: Any) -> ChangeRow:
    owner = owners.get(owner_guid(label["details"]))
    return ChangeRow(
        guid=guid,
        type="Label",
        element_id=owner.element_id if owner else None,
        story=int(label["floorIndex"]),
        action="set",
        field=field,
        before=before,
        after=after,
    )


def _from_favorite(label: NewLabel) -> dict:
    return {"field": LABEL_FAVORITE, "after": label.favorite_name}


def _new_label_row(parent: ElementRow, guid: str, field: str, after: str) -> ChangeRow:
    return ChangeRow(
        guid=guid,
        type="Label",
        element_id=parent.element_id,
        story=parent.story,
        action="create",
        field=field,
        after=after,
    )


def _misplaced(row: ChangeRow, label: dict) -> str | None:
    details = label["details"]
    if owner_guid(details) != row.guid or label["floorIndex"] != row.story:
        return "The new label does not belong to its element."
    if row.field == LABEL_TEXT and raw_text(details) != row.after:
        return f"The new label shows: {details.get('text')}"
    return None


def _moved_along(row: ChangeRow, before: dict, after: dict) -> list[ChangeRow]:
    old, new = before["details"], after["details"]
    pairs = (
        (LABEL_POSITION, _position(old), _position(new)),
        (LABEL_STYLE, _style(old), _style(new)),
        (LABEL_LAYER, before["layerIndex"], after["layerIndex"]),
    )
    return [
        row.model_copy(update={"action": "modify", "field": field, "before": None, "after": None})
        for field, then, now in pairs
        if then != now
    ]


def _position(details: dict) -> tuple:
    names = ("begCoordinate", "endCoordinate") if details["hasLeaderLine"] else ("begCoordinate",)
    return tuple(round(details[name][axis], 4) for name in names for axis in ("x", "y"))


def _style(details: dict) -> dict:
    style = {key: value for key, value in details.get("style", {}).items() if key not in FOLLOWS_THE_TEXT}
    return {key: round(value, 4) if isinstance(value, float) else value for key, value in style.items()}

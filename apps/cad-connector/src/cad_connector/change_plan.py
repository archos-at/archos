import json
from collections import defaultdict
from collections.abc import Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cached_property
from itertools import takewhile
from typing import Any

from cad_connector import created_elements
from cad_connector.archicad_port import canonical
from cad_connector.asked_elements import FLOOR_PLAN
from cad_connector.attribute_names import COMPOSITE, KIND_WORDS, LAYER, AttributeProperty
from cad_connector.automatic_rooms import finds_rooms, refuse_overlapping_rooms, refuse_unnamed_rooms
from cad_connector.build_up import Fields, from_tool_settings, item_fields, refuse_unnamed_build_up
from cad_connector.command_policy import command_policy
from cad_connector.command_reads import reviewed_schema
from cad_connector.created_elements import OPENINGS, Creation, created_type
from cad_connector.element_details import exists, read_details, row_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.element_reads import named_properties, read_rows
from cad_connector.elements_of_a_step import refuse_naming_nothing, refuse_other_kinds
from cad_connector.instances import Instance
from cad_connector.new_attributes import OVERWRITES, Made, NewAttributes
from cad_connector.property_catalogue import Property
from cad_connector.property_states import PropertyState, read_states, with_calculated
from cad_connector.seen_previews import TOUCHES
from cad_connector.shown_fields import refuse_unknown_attributes
from cad_connector.step_references import at_path, with_references
from cad_connector.step_schema import REFERENCE, holds_reference, params_of, params_problem
from cad_connector.step_touches import settled, touches_of
from cad_connector.typed_thickness import refuse_typed_thickness
from cad_connector.wire import CallFailed, ChangeInput, ElementRow, PropertyValue, Step, Touched, ValueStatus

SET_PROPERTIES = "SetPropertyValuesOfElements"
SAVE_PROJECT = "SaveProject"
NEVER_SAVED = "the project was never saved and has no file yet. Ask the person to save it in Archicad once."
DRY_RUN, DATABASE = "dryRun", "databaseId"
COPIES = ("Copy", "RotateCopy", "Duplicate", "Clone")
CREATES = ("Create", "Insert", "Place", *COPIES)
PLACES_ANEW = ("Align", "Distribute", "Recreate", "Scale", "Split")
NOTE_NEEDED = (
    "Archicad cannot rehearse this command, so its preview cannot show what it does. Add `note`: one sentence in the "
    "person's language that says what this step does to which things. They decide on that sentence."
)
SET_DETAILS = "elements_set_details_of_elements"
WITH_COMPOSITE = {
    "Wall": ("elements_modify_walls", "wallsWithDetails"),
    "Slab": ("elements_modify_slabs", "slabsWithDetails"),
    "Roof": ("elements_modify_roofs", "roofsWithDetails"),
    "Shell": ("elements_modify_shells", "shellsWithDetails"),
}
MODIFY_ZONES = ("elements_modify_zones", "zonesWithDetails")


@dataclass(frozen=True)
class Setting:
    guid: str
    prop: Property
    state: PropertyState | None
    after: Any
    use_default: bool = False
    calculated: bool = False

    @property
    def before(self) -> Any:
        return self.state.value if self.state else None

    @property
    def unchanged(self) -> bool:
        if self.state is None:
            return False
        return self.state.is_default if self.use_default else self.prop.same(self.before, self.after)

    @property
    def statuses(self) -> dict[str, ValueStatus]:
        without_own: ValueStatus = "calculated" if self.calculated else "default"
        before: ValueStatus = without_own if self.state and self.state.is_default else "own"
        after: ValueStatus = without_own if self.use_default else "own"
        if self.state is None:
            return {"after_status": after}
        return {"before_status": before, "after_status": after}

    def came_true(self, now: PropertyState | None) -> bool:
        if now is None:
            return False
        return now.is_default if self.use_default else self.prop.same(now.value, self.after)

    def as_parameter(self) -> dict:
        target = {"elementId": {"guid": self.guid}, "propertyId": {"guid": self.prop.guid}}
        if self.use_default:
            return {**target, "valueStatus": "Default"}
        return {**target, "propertyValue": {"value": self.prop.as_tapir_text(self.after)}}


@dataclass(frozen=True)
class PlannedStep:
    """A step of the change. Its number is its place in the change, counted from 0, which other steps name it by."""

    number: int
    command: str
    title: str
    params: dict
    key: str | None = None
    fields: Fields = field(default_factory=dict)
    note: str | None = None
    rehearsed: bool = True
    runs_dry: bool = False
    bare: bool = False
    replaces: frozenset[str] = frozenset()
    touches: tuple[Touched, ...] = ()
    is_one_thing: bool = False
    finishes: bool = False

    @property
    def as_dry_run(self) -> dict:
        return {**self.params, DRY_RUN: True}

    @property
    def as_compared(self) -> dict:
        reached = {TOUCHES: [one.model_dump() for one in self.touches]} if self.touches else {}
        return {"command": self.title, "parameters": self.params} | reached

    @property
    def said(self) -> str:
        return f"Step {self.number + 1}, {self.command}"

    @cached_property
    def items(self) -> list[dict]:
        if self.is_one_thing:
            return []
        lists = [one for one in self.params.values() if isinstance(one, list)]
        return next((one for one in lists if one and all(isinstance(item, dict) for item in one)), [])

    @property
    def action(self) -> str:
        if self.title.startswith(CREATES):
            return "create"
        return "delete" if self.title.startswith("Delete") else "modify"

    @property
    def is_drafted(self) -> bool:
        return self.title in EDITS or self.title == "SetDetailsOfElements" or self.title.startswith("Modify")

    @property
    def makes_copies(self) -> bool:
        return self.title.startswith(COPIES)

    @property
    def places_anew(self) -> bool:
        return self.title.startswith(PLACES_ANEW)

    @property
    def places(self) -> bool:
        return self.action == "create" or self.places_anew

    @property
    def in_a_drawing(self) -> bool:
        named = self.params.get(DATABASE)
        guid = named.get("guid", "") if isinstance(named, dict) else ""
        return bool(guid) and guid.lower() != FLOOR_PLAN[0]["databaseId"]["guid"]

    def touched(self) -> list[str]:
        own = [guid for guid in map(own_guid, self.items) if guid]
        return own if self.rehearsed else [*own, *_guids_in(self.params)]


@dataclass(frozen=True)
class Untold:
    """An item of a step whose outcome the connector cannot foretell field by field, or the step as a whole."""

    step: PlannedStep
    item: int
    guid: str | None


@dataclass(frozen=True)
class NamedValue:
    guid: str
    prop: AttributeProperty
    name: str


@dataclass(frozen=True)
class WantedValue:
    guid: str
    prop: Property
    value: Any
    use_default: bool


@dataclass(frozen=True)
class Plan:
    steps: tuple[PlannedStep, ...]
    settings: tuple[Setting, ...]
    elements: dict[str, ElementRow]
    details: dict[str, dict] = field(default_factory=dict)
    drafts: dict[str, ElementDraft] = field(default_factory=dict)
    creations: tuple[Creation, ...] = ()
    untold: tuple["Untold", ...] = ()
    already: int = 0
    new: NewAttributes = field(default_factory=NewAttributes)

    @property
    def changing(self) -> tuple[Setting, ...]:
        return tuple(one for one in self.settings if not one.unchanged)

    @property
    def unchanged(self) -> int:
        kept = sum(len(one.told) - len(list(one.changes())) for one in self.drafts.values())
        return self.already + kept + len(self.settings) - len(self.changing)

    @cached_property
    def values(self) -> PlannedStep | None:
        if not self.changing:
            return None
        number = max((one.number for one in self.steps), default=-1) + 1
        values = {"elementPropertyValues": [one.as_parameter() for one in self.changing]}
        return PlannedStep(number, SET_PROPERTIES, SET_PROPERTIES, values)

    @cached_property
    def finish(self) -> tuple[PlannedStep, ...]:
        return _split(self.steps)[1]

    @cached_property
    def work(self) -> tuple[PlannedStep, ...]:
        before, _ = _split(self.steps)
        return (*before, self.values) if self.values else before

    @cached_property
    def run(self) -> tuple[PlannedStep, ...]:
        return *self.work, *self.finish

    def before(self, step: PlannedStep, numbers: Collection[int]) -> list[int]:
        places = {one.number: at for at, one in enumerate(self.run)}
        return [one for one in numbers if places[one] < places[step.number]]

    @property
    def rehearsable(self) -> bool:
        return all(one.rehearsed for one in self.run)

    @property
    def made(self) -> list[Made]:
        return self.new.made

    def commands_to_compare(self) -> list[dict]:
        text = canonical([one.as_compared for one in self.run])
        for guid, stand_in in self.new.stand_ins.items():
            text = text.replace(guid, stand_in)
        return [*json.loads(text), *({"new": one} for one in self.new.stand_ins.values())]


def _split(steps: Sequence[PlannedStep]) -> tuple[tuple[PlannedStep, ...], tuple[PlannedStep, ...]]:
    finish = tuple(takewhile(lambda one: one.finishes, reversed(steps)))[::-1]
    return tuple(steps[: len(steps) - len(finish)]), finish


def own_guid(item: Any) -> str | None:
    if not isinstance(item, dict) or not isinstance(item.get("elementId"), dict):
        return None
    guid = item["elementId"].get("guid")
    return guid.upper() if isinstance(guid, str) else None


def _guids_in(value: Any) -> Iterator[str]:
    if isinstance(value, dict):
        if isinstance(value.get("guid"), str):
            yield value["guid"].upper()
        value = list(value.values())
    for one in value if isinstance(value, list) else ():
        yield from _guids_in(one)


async def make_plan(instance: Instance, wanted: ChangeInput, new: NewAttributes) -> Plan:
    if not wanted.properties and not wanted.steps:
        raise CallFailed("invalid", "The change names no property value and no step.")
    left = [(number, one) for number, one in enumerate(wanted.steps) if number not in new.answers]
    steps = tuple([await _planned(instance, number, one, new) for number, one in left])
    await refuse_typed_thickness(instance, wanted.properties)
    named, values = await _named_values(instance, wanted.properties)
    hosts = created_elements.host_guids(item for step in steps if step.action == "create" for item in step.items)
    touched = [guid for step in steps for guid in step.touched()]
    read = await read_details(instance, [*touched, *hosts, *(one.guid for one in named)])
    known = {*(guid for step in steps for guid in map(own_guid, step.items)), *hosts, *(one.guid for one in named)}
    details = {guid: one for guid, one in read.items() if guid in known or exists(one)}
    drafts = {guid: ElementDraft.of(guid, one) for guid, one in details.items() if exists(one)}
    for step in steps:
        there = [drafts[guid] for guid in map(own_guid, step.items) if guid in drafts]
        refuse_other_kinds(step.said, step.title, [(one.kind, one.before.get("id") or one.guid) for one in there])
    creations, untold = _followed(steps, drafts, details)
    own, already = await _attribute_steps(instance, named, drafts, len(wanted.steps))
    settings = await _settings(instance, values)
    others = await read_rows(
        instance, [guid for guid in dict.fromkeys(one.guid for one in settings) if guid not in drafts]
    )
    elements = {guid: row_of(guid, details[guid]) for guid in drafts} | {one.guid: one for one in others}
    before, finish = _split(steps)
    return Plan((*before, *own, *finish), settings, elements, details, drafts, creations, untold, already, new)


async def _planned(instance: Instance, number: int, step: Step, new: NewAttributes) -> PlannedStep:
    command = command_policy().allowed(step.command, ("change",), instance.version)
    schema = await reviewed_schema(instance, step.command)
    said = f"Step {number + 1}, {step.command}"
    if DRY_RUN in step.params:
        raise CallFailed("invalid", f"{said}: leave out {DRY_RUN}, the preview does that.")
    if problem := params_problem(schema, step.params):
        raise CallFailed("invalid", f"{said}: {problem}.")
    refuse_naming_nothing(said, step.params)
    refuse_overlapping_rooms(said, command.title, step.params)
    refuse_unnamed_rooms(said, command.title, step.params)
    if command.title == SAVE_PROJECT and instance.project.kind == "untitled":
        raise CallFailed("invalid", f"{said}: {NEVER_SAVED}")
    alone = DATABASE in step.params or finds_rooms(command.title, step.params)
    allowed = params_of(schema)
    lists = item_fields(schema)
    planned = PlannedStep(
        number,
        step.command,
        command.title,
        with_references(await settled(instance, command, step.params), _made_before(new)),
        fields=next((lists[name] for name in step.params if name in lists), {}),
        note=step.note,
        rehearsed=command.rehearsed and not alone,
        runs_dry=DRY_RUN in allowed and not command.touches and not finds_rooms(command.title, step.params),
        bare="params" not in schema.get("properties", {}),
        replaces=await _names_there(instance, command.makes, step),
        touches=await touches_of(instance, command, step.params, said),
        is_one_thing=command.touches_one_thing,
        finishes=command.finishes,
    )
    if not planned.rehearsed and not planned.runs_dry and not step.note:
        raise CallFailed("invalid", f"{said}: {NOTE_NEEDED}")
    if planned.action == "create":
        refuse_unnamed_build_up(said, dict(enumerate(planned.items)), planned.fields)
    if command.title == SET_PROPERTIES and any("valueStatus" not in one for one in planned.items):
        raise CallFailed("invalid", f"{said}: name the values in `properties`, where each is shown and checked.")
    if not step.params.get(OVERWRITES):
        await refuse_unknown_attributes(instance, planned.params, said)
    return planned


async def _names_there(instance: Instance, kind: str | None, step: Step) -> frozenset[str]:
    if kind is None or not step.params.get(OVERWRITES):
        return frozenset()
    return frozenset((await instance.attributes(kind, renewed=True)).by_name)


def _made_before(new: NewAttributes) -> Any:
    def found(number: int, path: str) -> Any:
        if number in new.answers:
            return at_path(new.answers, number, path)
        return {REFERENCE: {"commandIndex": number, "path": path}}

    return found


def _followed(
    steps: Sequence[PlannedStep], drafts: Mapping[str, ElementDraft], details: Mapping[str, dict]
) -> tuple[tuple[Creation, ...], tuple[Untold, ...]]:
    made = {step.number: step.items for step in steps}
    creations: list[Creation] = []
    untold: list[Untold] = []
    for step in steps:
        if not step.items:
            untold.append(Untold(step, 0, None))
        for at, item in enumerate(step.items):
            guid = own_guid(item)
            if step.makes_copies and guid in drafts:
                creations.append(created_elements.copy_of(step.number, at, details[guid], drafts[guid].after))
            elif step.action == "create":
                creations.append(_creation(step, at, item, details, made, drafts))
            elif step.action == "delete" and guid:
                continue
            elif guid not in drafts or not _is_told_by(step, item):
                untold.append(Untold(step, at, guid))
            elif item.get("copy") is True:
                copy = drafts[guid].copied()
                EDITS.get(step.title, _set_fields)(copy, item)
                creations.append(created_elements.copy_of(step.number, at, details[guid], copy.after))
            else:
                EDITS.get(step.title, _set_fields)(drafts[guid], item)
    return tuple(creations), tuple(untold)


def _creation(
    step: PlannedStep,
    at: int,
    item: dict,
    details: Mapping[str, dict],
    made: Mapping[int, Sequence[dict]],
    drafts: Mapping[str, ElementDraft],
) -> Creation:
    host = created_elements.host_of(item, details, made)
    if step.title in OPENINGS:
        created_elements.refuse_opening_outside(step.said, step.title, item, host, drafts)
    left = from_tool_settings(item, step.fields)
    there = item.get("name") in step.replaces
    return Creation(step.number, at, created_type(step.title), item, host, from_tool=left, replaces=there)


def _is_told_by(step: PlannedStep, item: dict) -> bool:
    """Whether the item itself says what becomes of its element. Some commands name the elements and, beside them, one
    value for all."""
    if not step.is_drafted or (step.title in EDITS and holds_reference(item)):
        return False
    return len(item) > 1


def _set_fields(draft: ElementDraft, item: dict) -> None:
    draft.set(item, "modify")


def _move(draft: ElementDraft, item: dict) -> None:
    draft.move((item["moveVector"]["x"], item["moveVector"]["y"], item["moveVector"]["z"]))


def _elevate(draft: ElementDraft, item: dict) -> None:
    draft.move((0.0, 0.0, item["elevation"]))


def _rotate(draft: ElementDraft, item: dict) -> None:
    draft.turn(item["rotation"]["beginPoint"], item["rotation"]["endPoint"], item["rotation"]["origin"])


def _mirror(draft: ElementDraft, item: dict) -> None:
    draft.mirror(item["mirrorAxis"]["beginPoint"], item["mirrorAxis"]["endPoint"])


EDITS = {"MoveElements": _move, "ElevateElements": _elevate, "RotateElements": _rotate, "MirrorElements": _mirror}


async def _named_values(
    instance: Instance, wanted: Sequence[PropertyValue]
) -> tuple[list[NamedValue], list[WantedValue]]:
    """The values that name an attribute of the project, and the plain property values."""
    properties = await named_properties(instance, [one.property for one in wanted])
    named: list[NamedValue] = []
    plain: list[WantedValue] = []
    _refuse_twice(wanted)
    for one in wanted:
        prop = properties[one.property]
        if not prop.editable:
            raise CallFailed("invalid", f"{prop.key} is not editable.")
        if one.use_default and isinstance(prop, AttributeProperty):
            raise CallFailed("invalid", f"{prop.key} has no default to go back to. Name the {prop.label} instead.")
        value = None if one.use_default else prop.written(one.value)
        if isinstance(prop, AttributeProperty):
            named.append(NamedValue(one.guid, prop, value))
        else:
            plain.append(WantedValue(one.guid, prop, value, one.use_default))
    return named, plain


def _refuse_twice(wanted: Sequence[PropertyValue]) -> None:
    entries: dict[tuple[str, str], list[str]] = defaultdict(list)
    for at, one in enumerate(wanted):
        value = "useDefault" if one.use_default else repr(one.value)
        entries[one.guid, one.property].append(f"properties[{at}] = {value}")
    twice = [f"{key} of element {guid}: {' and '.join(said)}" for (guid, key), said in entries.items() if len(said) > 1]
    if twice:
        raise CallFailed("invalid", f"Set each property of an element once. Set twice: {'; '.join(twice)}.")


async def _attribute_steps(
    instance: Instance, named: Sequence[NamedValue], drafts: Mapping[str, ElementDraft], first: int
) -> tuple[list[PlannedStep], int]:
    items: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    already = 0
    for guid, prop, name in ((one.guid, one.prop, one.name) for one in named):
        if guid not in drafts:
            raise CallFailed("archicad", f"Archicad knows no element {guid}, so its {prop.key} cannot be set.")
        found = (await instance.attributes(prop.attribute)).by_name.get(name)
        attribute = found or (await instance.attributes(prop.attribute, renewed=True)).named(name)
        draft = drafts[guid]
        command, list_name = _command_for(prop, draft)
        given = _given(prop, attribute.index, attribute.guid)
        if draft.after.get(prop.path) in (attribute.index, attribute.guid):
            already += 1
            continue
        draft.set(given, "set")
        items[command, list_name, prop.key].append({"elementId": {"guid": guid}, **given})
    steps = []
    for number, ((command, list_name, key), given) in enumerate(items.items(), start=first):
        title = command_policy().allowed(command, ("change",), instance.version).title
        await reviewed_schema(instance, command)
        steps.append(PlannedStep(number, command, title, {list_name: given}, key))
    return steps, already


def _command_for(prop: AttributeProperty, draft: ElementDraft) -> tuple[str, str]:
    if prop.attribute == LAYER:
        return SET_DETAILS, "elementsWithDetails"
    if prop.attribute == COMPOSITE and draft.kind in WITH_COMPOSITE:
        return WITH_COMPOSITE[draft.kind]
    if prop.attribute != COMPOSITE and draft.kind == "Zone":
        return MODIFY_ZONES
    label = draft.before.get("id") or draft.guid
    word = KIND_WORDS[prop.attribute]
    raise CallFailed("invalid", f"{draft.kind} {label} has no {word}, so {prop.key} cannot be set on it.")


def _given(prop: AttributeProperty, index: int, guid: str) -> dict:
    if prop.attribute == LAYER:
        return {"details": {prop.path: index}}
    structure = {"structureType": "Composite"} if prop.attribute == COMPOSITE else {}
    return {**structure, prop.path: {"guid": guid}}


async def _settings(instance: Instance, wanted: Sequence[WantedValue]) -> tuple[Setting, ...]:
    states = await read_states(instance, [(one.guid, one.prop) for one in wanted])
    settings = [
        Setting(one.guid, one.prop, states.get((one.guid, one.prop.key)), one.value, one.use_default) for one in wanted
    ]
    without_own = [one.prop for one in settings if one.use_default or (one.state and one.state.is_default)]
    calculated = await with_calculated(instance, without_own)
    return tuple(replace(one, calculated=one.prop.guid in calculated) for one in settings)


def item_label(plan: Plan, step: PlannedStep, at: int) -> str:
    if step not in plan.steps:
        setting = plan.changing[at]
        return f"{element_label(plan, setting.guid)}, {setting.prop.key}"
    guid = own_guid(step.items[at]) if at < len(step.items) else None
    name = element_label(plan, guid) if guid else f"item {at + 1}"
    return f"{name}, {step.key}" if step.key else f"step {step.number + 1} ({step.command}), {name}"


def element_label(plan: Plan, guid: str) -> str:
    row = plan.elements.get(guid)
    return f"{row.type} {row.element_id or ''} ({guid})" if row else f"element {guid}"


def answered_items(response: dict) -> Iterator[tuple[int, dict]]:
    for value in response.values():
        if isinstance(value, list):
            yield from ((at, one) for at, one in enumerate(value) if isinstance(one, dict))

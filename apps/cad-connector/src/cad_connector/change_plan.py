from collections import defaultdict
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from cad_connector import created_elements
from cad_connector.attribute_names import COMPOSITE, KIND_WORDS, LAYER, AttributeProperty
from cad_connector.build_up import Fields, from_tool_settings, item_fields, refuse_unnamed_build_up
from cad_connector.command_policy import command_policy
from cad_connector.command_reads import reviewed_schema
from cad_connector.created_elements import OPENINGS, Creation, created_type
from cad_connector.element_details import exists, read_details, row_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.element_reads import named_properties, read_rows
from cad_connector.instances import Instance
from cad_connector.property_catalogue import Property
from cad_connector.property_states import PropertyState, read_states, with_calculated
from cad_connector.shown_fields import refuse_unknown_attributes
from cad_connector.step_schema import holds_reference, params_problem
from cad_connector.typed_thickness import refuse_typed_thickness
from cad_connector.wire import CallFailed, ChangeInput, ElementRow, PropertyValue, Step, ValueStatus

SET_PROPERTIES = "SetPropertyValuesOfElements"
BATCH_ONLY_PARAMETERS = ("dryRun", "databaseId")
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
    def statuses(self) -> dict[str, ValueStatus | bool]:
        without_own: ValueStatus = "calculated" if self.calculated else "default"
        before: ValueStatus = without_own if self.state and self.state.is_default else "own"
        after: ValueStatus = without_own if self.use_default else "own"
        if self.state is None:
            return {"after_status": after}
        return {"before_status": before, "before_calculated": before != "own", "after_status": after}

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
    command: str
    title: str
    params: dict
    key: str | None = None
    fields: Fields = field(default_factory=dict)

    @property
    def items(self) -> list:
        return next((value for value in self.params.values() if isinstance(value, list)), [])

    @property
    def action(self) -> str:
        if self.title.startswith("Create"):
            return "create"
        return "delete" if self.title.startswith("Delete") else "modify"

    @property
    def is_drafted(self) -> bool:
        return self.title in EDITS or self.title == "SetDetailsOfElements" or self.title.startswith("Modify")

    def touched(self) -> list[str]:
        return [guid for guid in map(own_guid, self.items) if guid]


@dataclass(frozen=True)
class Untold:
    """An item of a step whose outcome the connector cannot foretell field by field."""

    step: PlannedStep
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

    @property
    def changing(self) -> tuple[Setting, ...]:
        return tuple(one for one in self.settings if not one.unchanged)

    @property
    def unchanged(self) -> int:
        kept = sum(len(one.told) - len(list(one.changes())) for one in self.drafts.values())
        return self.already + kept + len(self.settings) - len(self.changing)

    def commands(self) -> list[dict]:
        batch = [{"command": one.title, "parameters": one.params} for one in self.steps]
        if self.changing:
            values = [one.as_parameter() for one in self.changing]
            batch.append({"command": SET_PROPERTIES, "parameters": {"elementPropertyValues": values}})
        return batch


def own_guid(item: Any) -> str | None:
    if not isinstance(item, dict) or not isinstance(item.get("elementId"), dict):
        return None
    guid = item["elementId"].get("guid")
    return guid.upper() if isinstance(guid, str) else None


async def make_plan(instance: Instance, wanted: ChangeInput) -> Plan:
    if not wanted.properties and not wanted.steps:
        raise CallFailed("invalid", "The change names no property value and no step.")
    steps = tuple([await _planned(instance, at, one) for at, one in enumerate(wanted.steps, start=1)])
    await refuse_typed_thickness(instance, wanted.properties)
    named, values = await _named_values(instance, wanted.properties)
    items = ((step.title, item) for step in steps for item in step.items if isinstance(item, dict))
    hosts = created_elements.host_guids(items)
    touched = [guid for step in steps for guid in step.touched()]
    details = await read_details(instance, [*touched, *hosts, *(one.guid for one in named)])
    drafts = {guid: ElementDraft.of(guid, one) for guid, one in details.items() if exists(one)}
    creations, untold = _followed(steps, drafts, details)
    own, already = await _attribute_steps(instance, named, drafts)
    settings = await _settings(instance, values)
    others = await read_rows(
        instance, [guid for guid in dict.fromkeys(one.guid for one in settings) if guid not in drafts]
    )
    elements = {guid: row_of(guid, details[guid]) for guid in drafts} | {one.guid: one for one in others}
    return Plan((*steps, *own), settings, elements, details, drafts, creations, untold, already)


async def _planned(instance: Instance, number: int, step: Step) -> PlannedStep:
    command = command_policy().allowed(step.command, ("change",), instance.version)
    schema = await reviewed_schema(instance, step.command)
    said = f"Step {number}, {step.command}"
    for name in BATCH_ONLY_PARAMETERS:
        if name in step.params:
            raise CallFailed("invalid", f"{said}: leave out {name}.")
    if problem := params_problem(schema, step.params):
        raise CallFailed("invalid", f"{said}: {problem}.")
    lists = item_fields(schema)
    fields = next((lists[name] for name in step.params if name in lists), {})
    planned = PlannedStep(step.command, command.title, step.params, fields=fields)
    if planned.action == "create":
        items = {at: one for at, one in enumerate(planned.items) if isinstance(one, dict)}
        refuse_unnamed_build_up(said, items, planned.fields)
    if command.title == SET_PROPERTIES and any("valueStatus" not in one for one in planned.items):
        raise CallFailed("invalid", f"{said}: name the values in `properties`, where each is shown and checked.")
    await refuse_unknown_attributes(instance, step.params, said)
    return planned


def _followed(
    steps: Sequence[PlannedStep], drafts: Mapping[str, ElementDraft], details: Mapping[str, dict]
) -> tuple[tuple[Creation, ...], tuple[Untold, ...]]:
    """Plays the steps through on the drafts, and answers what they make and what stays open."""
    made = [step.items for step in steps]
    creations: list[Creation] = []
    untold: list[Untold] = []
    for at, step in enumerate(steps):
        for item in step.items:
            guid = own_guid(item)
            if step.action == "create":
                given = item if isinstance(item, dict) else {}
                host = created_elements.host_of(given, details, made) if step.title in OPENINGS else {}
                if step.title in OPENINGS:
                    said = f"Step {at + 1}, {step.command}"
                    created_elements.refuse_opening_outside(said, step.title, given, host, drafts)
                left = from_tool_settings(given, step.fields)
                creations.append(Creation(at, created_type(step.title), given, host, from_tool=left))
            elif step.action == "delete":
                continue
            elif guid not in drafts or not step.is_drafted or (step.title in EDITS and holds_reference(item)):
                untold.append(Untold(step, guid))
            elif item.get("copy") is True:
                copy = drafts[guid].copied()
                EDITS.get(step.title, _set_fields)(copy, item)
                creations.append(created_elements.copy_of(at, details[guid], copy.after))
            else:
                EDITS.get(step.title, _set_fields)(drafts[guid], item)
    return tuple(creations), tuple(untold)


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
    instance: Instance, named: Sequence[NamedValue], drafts: Mapping[str, ElementDraft]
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
    for (command, list_name, key), given in items.items():
        title = command_policy().allowed(command, ("change",), instance.version).title
        await reviewed_schema(instance, command)
        steps.append(PlannedStep(command, title, {list_name: given}, key))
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


def item_label(plan: Plan, step: int, at: int) -> str:
    if step >= len(plan.steps):
        setting = plan.changing[at]
        return f"{element_label(plan, setting.guid)}, {setting.prop.key}"
    planned = plan.steps[step]
    guid = own_guid(planned.items[at]) if at < len(planned.items) else None
    name = element_label(plan, guid) if guid else f"item {at + 1}"
    return f"{name}, {planned.key}" if planned.key else f"step {step + 1} ({planned.command}), {name}"


def element_label(plan: Plan, guid: str) -> str:
    row = plan.elements.get(guid)
    return f"{row.type} {row.element_id or ''} ({guid})" if row else f"element {guid}"


def answered_items(response: dict) -> Iterator[tuple[int, dict]]:
    for value in response.values():
        if isinstance(value, list):
            yield from ((at, one) for at, one in enumerate(value) if isinstance(one, dict))

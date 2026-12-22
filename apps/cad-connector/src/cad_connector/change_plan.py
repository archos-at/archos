from collections import defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from cad_connector.command_policy import command_policy
from cad_connector.command_reads import reviewed_schema
from cad_connector.element_reads import as_elements, named_properties, read_rows
from cad_connector.instances import Instance
from cad_connector.property_catalogue import Property
from cad_connector.wire import CallFailed, ChangeInput, ElementRow, PropertyValue, Step

SET_PROPERTIES = "SetPropertyValuesOfElements"
BATCH_ONLY_PARAMETERS = ("dryRun", "databaseId")


@dataclass(frozen=True)
class Setting:
    guid: str
    prop: Property
    before: Any
    after: Any
    readable: bool

    @property
    def unchanged(self) -> bool:
        return self.readable and self.prop.same(self.before, self.after)

    def as_parameter(self) -> dict:
        return {
            "elementId": {"guid": self.guid},
            "propertyId": {"guid": self.prop.guid},
            "propertyValue": {"value": self.prop.as_tapir_text(self.after)},
        }


@dataclass(frozen=True)
class PlannedStep:
    command: str
    title: str
    params: dict

    @property
    def items(self) -> list:
        return next((value for value in self.params.values() if isinstance(value, list)), [])

    @property
    def action(self) -> str:
        if self.title.startswith("Create"):
            return "create"
        return "delete" if self.title.startswith("Delete") else "modify"

    def touched(self) -> list[str]:
        return [guid for guid in map(own_guid, self.items) if guid]


@dataclass(frozen=True)
class Plan:
    steps: tuple[PlannedStep, ...]
    settings: tuple[Setting, ...]
    elements: dict[str, ElementRow]

    @property
    def changing(self) -> tuple[Setting, ...]:
        return tuple(one for one in self.settings if not one.unchanged)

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
    settings = await _settings(instance, wanted.properties)
    touched = dict.fromkeys([*(one.guid for one in settings), *(guid for step in steps for guid in step.touched())])
    rows = await read_rows(instance, list(touched))
    return Plan(steps, settings, {one.guid: one for one in rows})


async def _planned(instance: Instance, number: int, step: Step) -> PlannedStep:
    command = command_policy().allowed(step.command, ("change",), instance.version)
    await reviewed_schema(instance, step.command)
    for name in BATCH_ONLY_PARAMETERS:
        if name in step.params:
            raise CallFailed("invalid", f"Step {number}, {step.command}: leave out {name}.")
    return PlannedStep(step.command, command.title, step.params)


async def _settings(instance: Instance, wanted: Sequence[PropertyValue]) -> tuple[Setting, ...]:
    properties = await named_properties(instance, [one.property for one in wanted])
    after: dict[tuple[str, str], Any] = {}
    for one in wanted:
        prop = properties[one.property]
        if not prop.editable:
            raise CallFailed("invalid", f"{prop.key} is not editable.")
        if (one.guid, prop.key) in after:
            raise CallFailed("invalid", f"{prop.key} of element {one.guid} is set twice.")
        after[one.guid, prop.key] = prop.written(one.value)
    before = await read_values(instance, [(guid, properties[key]) for guid, key in after])
    return tuple(
        Setting(guid, properties[key], before.get((guid, key)), value, (guid, key) in before)
        for (guid, key), value in after.items()
    )


async def read_values(instance: Instance, wanted: Sequence[tuple[str, Property]]) -> dict[tuple[str, str], Any]:
    known = {prop.key: prop for _, prop in wanted}
    keys: dict[str, list[str]] = defaultdict(list)
    for guid, prop in wanted:
        keys[guid].append(prop.key)
    alike: dict[tuple[str, ...], list[str]] = defaultdict(list)
    for guid, names in keys.items():
        alike[tuple(sorted(names))].append(guid)
    values: dict[tuple[str, str], Any] = {}
    for names, guids in alike.items():
        properties = [known[name] for name in names]
        async for guid, items in _typed_values(instance, guids, properties):
            values |= {
                (guid, prop.key): prop.shown(item)
                for prop, item in zip(properties, items, strict=True)
                if "propertyValue" in item
            }
    return values


async def _typed_values(instance: Instance, guids: list[str], properties: list[Property]):
    asked = {
        "elements": as_elements(guids),
        "properties": [{"propertyId": {"guid": one.guid}} for one in properties],
    }
    answer = await instance.archicad.everything(
        "properties_get_typed_property_values_of_elements", asked, "propertyValuesForElements"
    )
    for guid, found in zip(guids, answer["propertyValuesForElements"], strict=True):
        if "propertyValues" in found:
            yield guid, found["propertyValues"]


def item_label(plan: Plan, step: int, at: int) -> str:
    if step >= len(plan.steps):
        setting = plan.changing[at]
        return f"{element_label(plan, setting.guid)}, {setting.prop.key}"
    planned = plan.steps[step]
    guid = own_guid(planned.items[at]) if at < len(planned.items) else None
    name = element_label(plan, guid) if guid else f"item {at + 1}"
    return f"step {step + 1} ({planned.command}), {name}"


def element_label(plan: Plan, guid: str) -> str:
    row = plan.elements.get(guid)
    return f"{row.type} {row.element_id or ''} ({guid})" if row else f"element {guid}"


def answered_items(response: dict) -> Iterator[tuple[int, dict]]:
    for value in response.values():
        if isinstance(value, list):
            yield from ((at, one) for at, one in enumerate(value) if isinstance(one, dict))

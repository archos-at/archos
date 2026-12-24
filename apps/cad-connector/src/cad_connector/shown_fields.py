import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from cad_connector.attribute_names import KIND_WORDS, SETTABLE, AttributeList
from cad_connector.element_details import (
    attribute_kind,
    attributes_in,
    is_angle,
    is_number,
)
from cad_connector.element_drafts import ROTATION, RUNS, TEXT, FieldChange
from cad_connector.instances import Instance
from cad_connector.property_catalogue import UNITS
from cad_connector.wire import CallFailed, ChangeRow, ElementRow

FIELD_KEYS = {path: key for key, (_, path) in SETTABLE.items()} | {"id": "General_ElementID", "floorIndex": "story"}
ZONE_KEYS = {"name": "Zone_ZoneName", "numberStr": "Zone_ZoneNumber"}
SHOWN_POINTS = 12


@dataclass(frozen=True)
class ShownFields:
    """Turns the fields and values of element details into the names and units a person reads."""

    attributes: Mapping[str, AttributeList]
    stories: Mapping[int, str]

    @classmethod
    async def reading(cls, instance: Instance, kinds: Iterable[str]) -> "ShownFields":
        attributes = {kind: await instance.attributes(kind) for kind in dict.fromkeys(kinds)}
        return cls(attributes, {one.index: one.name for one in await instance.stories()})

    def row(self, change: FieldChange, element: ElementRow) -> ChangeRow:
        return ChangeRow(
            guid=change.guid,
            type=element.type,
            element_id=element.element_id,
            story=element.story,
            action=change.action,
            field=self.name(change.path, element.type),
            before=self.value(change.path, change.before),
            after=self.value(change.path, change.after),
            unit=UNITS["angle"] if _in_degrees(change.path, change.before, change.after) else None,
        )

    def name(self, path: str, element_type: str | None = None) -> str:
        if element_type == "Zone" and path in ZONE_KEYS:
            return ZONE_KEYS[path]
        if path in FIELD_KEYS:
            return FIELD_KEYS[path]
        if attribute_kind(path):
            return path.removesuffix(".attributeId").removesuffix("Id").removesuffix("Index")
        return path

    def value(self, path: str, value: Any) -> Any:
        if value is None:
            return None
        if path == RUNS and isinstance(value, list):
            return "".join(str(one.get(TEXT, "")) for one in value)
        if isinstance(value, dict | list):
            return self._inner(path, value)
        if kind := attribute_kind(path):
            known = self.attributes.get(kind)
            found = known.find(value) if known else None
            return found.name if found else None
        if path == "floorIndex" and is_number(value):
            return self.stories.get(int(value)) or str(int(value))
        if is_number(value) and not isinstance(value, int):
            return _rounded(math.degrees(value)) if _in_degrees(path, value) else _rounded(value)
        return value

    def _inner(self, path: str, value: Any) -> Any:
        if isinstance(value, dict):
            if set(value) == {"guid"}:
                return self.value(path, str(value["guid"]).upper())
            return {name: self.value(f"{path}.{name}", one) for name, one in value.items()}
        if value and all(isinstance(one, dict) and {"x", "y"} <= set(one) for one in value):
            corners = [f"{_rounded(one['x'], 3):g}/{_rounded(one['y'], 3):g}" for one in value]
            rest = [f"… {len(corners)}"] if len(corners) > SHOWN_POINTS else []
            return "  ".join([*corners[:SHOWN_POINTS], *rest])
        return [self.value(path, one) for one in value]


def _in_degrees(path: str, *values: Any) -> bool:
    turned = is_angle(path) or path == ROTATION
    return turned and any(is_number(one) and not isinstance(one, int) for one in values)


def _rounded(value: float, digits: int = 6) -> float:
    return round(value, digits) + 0.0


def kinds_of(changes: Iterable[FieldChange]) -> set[str]:
    return {
        kind for change in changes for value in (change.before, change.after) for kind in _kinds(change.path, value)
    }


def _kinds(path: str, value: Any) -> Iterable[str]:
    if isinstance(value, dict | list):
        return {kind for kind, _, _ in attributes_in(value, path)}
    kind = attribute_kind(path)
    return {kind} if kind and value is not None else ()


async def refuse_unknown_attributes(instance: Instance, given: Mapping, said: str) -> None:
    for kind, path, reference in dict.fromkeys(attributes_in(given)):
        if (await instance.attributes(kind)).find(reference):
            continue
        if (await instance.attributes(kind, renewed=True)).find(reference) is None:
            how = "index" if is_number(reference) else "GUID"
            word = KIND_WORDS[kind]
            raise CallFailed("invalid", f"{said}: {path}: there is no {word} with the {how} {reference}.")

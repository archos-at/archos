import difflib
import math
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from cad_connector.archicad_port import ArchicadPort
from cad_connector.wire import CallFailed

UNITS = {"length": "m", "area": "m2", "volume": "m3", "angle": "deg"}
MEASURES = {"Length": "length", "Area": "area", "Volume": "volume", "Angle": "angle"}
VALUES = {"Integer": "integer", "Real": "number", "String": "string", "Boolean": "boolean"}
CHOICES = {"SingleChoiceEnumeration": "singleEnum", "MultipleChoiceEnumeration": "multiEnum"}
NUMERIC = frozenset({"number", "integer", *UNITS})
NEAR_MATCHES = 5
IS_AN_OPTION, IN_THE_NAME, IN_AN_OPTION, NOT_FOUND = range(4)
TRUE_FALSE = {"true": True, "false": False}


@dataclass(frozen=True)
class Property:
    key: str
    guid: str
    type: str
    editable: bool
    label: str
    options: tuple[str, ...] | None = None
    option_names: Mapping[str, str] | None = None
    calculated: bool = False
    group: str = ""
    name: str = ""
    custom: bool = False

    @property
    def shown_name(self) -> str:
        return self.key if self.custom else self.name

    @property
    def base_type(self) -> str:
        return self.type.removesuffix("List")

    @property
    def is_list(self) -> bool:
        return self.type.endswith("List") or self.type == "multiEnum"

    @property
    def is_numeric(self) -> bool:
        return self.type in NUMERIC

    def column(self) -> dict:
        return {
            "key": self.key,
            "type": self.type,
            "unit": UNITS.get(self.base_type),
            "editable": self.editable,
            "calculated": self.calculated,
        }

    def described(self) -> dict:
        options = list(self.options) if self.options is not None else None
        return self.column() | {"label": self.label, "options": options}

    def shown(self, item: Mapping[str, Any]) -> Any:
        value = item.get("propertyValue", {})
        if value.get("status") != "normal":
            return None
        if self.type == "multiEnum":
            return [self._option(one["enumValueId"]) for one in value["value"]]
        if self.type == "singleEnum":
            return self._option(value["value"])
        if self.base_type == "angle":
            return _in_degrees(value["value"])
        return value["value"]

    def _option(self, identifier: Mapping[str, str]) -> str:
        text = identifier.get("displayValue") or identifier.get("nonLocalizedValue", "")
        return (self.option_names or {}).get(text, text)

    def chosen_text(self, operator: str, value: Any) -> str:
        if self.options is None:
            return self.criterion_text(value)
        if operator == "contains":
            if any(folded(_plain(value)) in folded(one) for one in self.options):
                return _plain(value)
            raise self._no_such_option(value)
        parts = _plain(value).split(";") if self.type == "multiEnum" else [_plain(value)]
        return "; ".join(self._known_option(one.strip()) for one in parts)

    def criterion_text(self, value: Any) -> str:
        if self.type == "angle":
            return repr(math.radians(_number(self, value)))
        return repr(_number(self, value)) if self.is_numeric else _plain(value)

    def written(self, value: Any) -> Any:
        if self.type == "boolean":
            return _boolean(self, value)
        if self.is_list:
            return self._written_list(value)
        if self.type == "integer":
            return _whole_number(self, value)
        if self.is_numeric:
            return _number(self, value)
        if not isinstance(value, str):
            raise CallFailed("invalid", f"{self.key} takes a text.")
        return self._known_option(value) if self.type == "singleEnum" else value

    def _written_list(self, value: Any) -> list:
        items = value if isinstance(value, list) else [value]
        if self.type == "multiEnum":
            return [self._known_option(_plain(one)) for one in items]
        if self.base_type == "boolean":
            return [_boolean(self, one) for one in items]
        if self.base_type == "integer":
            return [_whole_number(self, one) for one in items]
        if self.base_type in NUMERIC:
            return [_number(self, one) for one in items]
        texts = [_plain(one) for one in items]
        if any(";" in one for one in texts):
            raise CallFailed("invalid", f"{self.key}: a text in a list cannot hold a semicolon.")
        return texts

    def _known_option(self, value: str) -> str:
        if self.options is None or value in self.options:
            return value
        alike = [one for one in self.options if folded(one) == folded(value)]
        if len(alike) != 1:
            raise self._no_such_option(value)
        return alike[0]

    def _no_such_option(self, value: Any) -> CallFailed:
        return CallFailed("invalid", f"{self.key} has no option {value}. It takes one of: {', '.join(self.options)}.")

    def as_tapir_text(self, value: Any) -> str:
        if isinstance(value, list):
            return "; ".join(map(_listed_text, value))
        return _without_exponent(value) if isinstance(value, float) else _plain(value)

    def same(self, one: Any, other: Any) -> bool:
        if isinstance(one, list) and isinstance(other, list):
            if self.type == "multiEnum":
                return set(one) == set(other)
            return len(one) == len(other) and all(map(self.same, one, other))
        if self.base_type in NUMERIC and None not in (one, other):
            return math.isclose(one, other, rel_tol=1e-9, abs_tol=1e-6)
        return one == other


def _in_degrees(value: Any) -> Any:
    if isinstance(value, list):
        return [_in_degrees(one) for one in value]
    return round(math.degrees(value), 9)


def _plain(value: Any) -> str:
    return str(value).lower() if isinstance(value, bool) else str(value)


def _without_exponent(value: float) -> str:
    """Archicad reads a number up to the first character it does not expect, so 1e-05 would be written as 1."""
    return format(Decimal(repr(value)), "f")


def _listed_text(value: Any) -> str:
    """In a list Archicad takes 1 and 0 for a boolean, and beside them only the words of its own language."""
    if isinstance(value, bool):
        return str(int(value))
    return _without_exponent(value) if isinstance(value, float) else _plain(value)


def _whole_number(prop: Property, value: Any) -> int:
    number = _number(prop, value)
    if number != int(number):
        raise CallFailed("invalid", f"{prop.key} takes a whole number, not {value}.")
    return int(number)


def _number(prop: Property, value: Any) -> float:
    if isinstance(value, bool):
        raise CallFailed("invalid", f"{prop.key} takes a number.")
    try:
        number = float(value)
    except (TypeError, ValueError) as error:
        raise CallFailed("invalid", f"{prop.key} takes a number, not {value!r}.") from error
    if not math.isfinite(number):
        raise CallFailed("invalid", f"{prop.key} takes a finite number.")
    return number


def _boolean(prop: Property, value: Any) -> bool:
    known = TRUE_FALSE.get(_plain(value).lower())
    if known is None:
        raise CallFailed("invalid", f"{prop.key} takes true or false.")
    return known


def folded(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(one for one in decomposed if not unicodedata.combining(one))


def _closeness(prop: Property, wanted: str) -> int:
    options = [folded(one) for one in prop.options or ()]
    if wanted and wanted in options:
        return IS_AN_OPTION
    name, words = folded(f"{prop.key} {prop.label}"), wanted.split()
    if all(word in name for word in words):
        return IN_THE_NAME
    everything = " ".join([name, *options])
    return IN_AN_OPTION if all(word in everything for word in words) else NOT_FOUND


@dataclass(frozen=True)
class PropertyCatalogue:
    by_key: Mapping[str, Property]

    def get(self, key: str) -> Property | None:
        return self.by_key.get(key)

    def unknown(self, key: str) -> CallFailed:
        names = {folded(one): one for one in self.by_key}
        near = [names[one] for one in difflib.get_close_matches(folded(key), names, NEAR_MATCHES, 0.5)]
        wanted = folded(key.rpartition("/")[2])
        holding = [one for one in self.by_key if wanted and wanted in folded(one)]
        matches = list(dict.fromkeys([*holding, *near]))[:NEAR_MATCHES]
        hint = f" Near matches: {', '.join(matches)}." if matches else ""
        return CallFailed("invalid", f"There is no property {key} in this project.{hint}")

    def search(self, text: str) -> list[Property]:
        wanted = folded(text).strip()
        ranked = [(_closeness(one, wanted), one) for one in self.by_key.values()]
        return [one for rank, one in sorted(ranked, key=lambda found: found[0]) if rank < NOT_FOUND]


async def read_catalogue(archicad: ArchicadPort) -> PropertyCatalogue:
    names = await archicad.everything("properties_get_all_property_names", None, "properties")
    built_in = [one for one in names["properties"] if one["type"] == "BuiltIn"]
    ids = await archicad.call("properties_get_property_ids", {"properties": built_in})
    built_in_names = {
        found["propertyId"]["guid"].upper(): one["nonLocalizedName"]
        for one, found in zip(built_in, ids["properties"], strict=True)
        if "propertyId" in found
    }
    details = await archicad.everything("properties_get_all_properties", {"includeAvailability": False}, "properties")
    found = (_property(one, built_in_names) for one in details["properties"])
    return PropertyCatalogue({one.key: one for one in found if one is not None})


def _property(details: Mapping[str, Any], built_in_names: Mapping[str, str]) -> Property | None:
    guid = details["propertyId"]["guid"].upper()
    group, name, custom = details["propertyGroupName"], details["propertyName"], details["propertyType"] == "Custom"
    label = f"{group}/{name}"
    key = label if custom else built_in_names.get(guid)
    kind = _type(details)
    if key is None or kind is None:
        return None
    choices = [one["enumValue"] for one in details.get("possibleEnumValues", [])]
    options = tuple(one["displayValue"] for one in choices) if kind in CHOICES.values() else None
    names = {one["nonLocalizedValue"]: one["displayValue"] for one in choices if one.get("nonLocalizedValue")}
    editable, calculated = details["propertyIsEditable"], details["isExpressionBased"]
    return Property(key, guid, kind, editable, label, options, names, calculated, group, name, custom)


def _type(details: Mapping[str, Any]) -> str | None:
    collection = details["propertyCollectionType"]
    if collection in CHOICES:
        return CHOICES[collection]
    plain = MEASURES.get(details["propertyMeasureType"]) or VALUES.get(details["propertyValueType"])
    if plain is None:
        return None
    return f"{plain}List" if collection == "List" else plain

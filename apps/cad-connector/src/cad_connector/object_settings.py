import math
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from cad_connector.asked_elements import as_elements
from cad_connector.attribute_names import AttributeList
from cad_connector.instances import Instance

READ, WRITE = "elements_get_gdl_parameters_of_elements", "elements_set_gdl_parameters_of_elements"
ATTRIBUTE_KINDS = {
    "Material": "Surface",
    "FillPattern": "Fill",
    "LineType": "Line",
    "BuildingMaterial": "BuildingMaterial",
    "Profile": "Profile",
}
Settings = Sequence[Mapping[str, Any]]


@dataclass(frozen=True)
class ObjectSettings:
    """What Archicad calls the settings of doors, windows and objects, and the surfaces and fills in them."""

    titles: Mapping[str, Mapping[str, str]]
    attributes: Mapping[str, AttributeList]

    @classmethod
    async def reading(cls, instance: Instance, told: Mapping[str, Settings]) -> "ObjectSettings":
        if not told:
            return cls({}, {})
        kinds = {one["type"] for settings in told.values() for one in settings} & ATTRIBUTE_KINDS.keys()
        attributes = {one: await instance.attributes(ATTRIBUTE_KINDS[one]) for one in sorted(kinds)}
        asked = {
            "elements": as_elements(told),
            "parameterNames": sorted({one["name"] for settings in told.values() for one in settings}),
            "includePossibleValues": False,
        }
        answer = await instance.archicad.everything(READ, asked, "gdlParametersOfElements")
        listed = zip(told, answer["gdlParametersOfElements"], strict=True)
        return cls({guid: _titles(found.get("parameters", ())) for guid, found in listed}, attributes)

    def by_name(self, guid: str, item: Mapping[str, Any], settings: Settings) -> dict[str, Any]:
        """Without what a library part notes for itself: nobody asked for it, and Archicad has no name for it."""
        titles, wanted = self.titles.get(guid, {}), _wanted(item)
        named = ((titles.get(one["name"]) or _own_name(one, wanted), one) for one in settings)
        return {name: self._value(one) for name, one in named if name}

    def _value(self, setting: Mapping[str, Any]) -> Any:
        kind, value = setting["type"], setting.get("value")
        if kind in self.attributes:
            found = self.attributes[kind].find(value)
            return found.name if found else value
        if kind == "Angle" and not isinstance(value, list):
            return round(math.degrees(value), 6)
        return setting.get("valueDescription", value)


def _wanted(item: Mapping[str, Any]) -> set[str | int]:
    given = item.get("gdlParameters", ())
    return {one["name"].casefold() if "name" in one else one["index"] for one in given}


def _own_name(setting: Mapping[str, Any], wanted: set[str | int]) -> str | None:
    return setting["name"] if {setting["name"].casefold(), setting["index"]} & wanted else None


def _titles(settings: Settings) -> dict[str, str]:
    seen = Counter(one["displayName"] for one in settings)
    return {
        one["name"]: one["displayName"] if seen[one["displayName"]] == 1 else f"{one['displayName']} ({one['name']})"
        for one in settings
        if one["displayName"]
    }

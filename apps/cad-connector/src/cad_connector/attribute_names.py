import difflib
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from functools import cached_property
from typing import Any

from cad_connector.archicad_port import ArchicadPort
from cad_connector.composite_builds import CompositeBuild, Layer
from cad_connector.property_catalogue import Property, PropertyCatalogue, folded
from cad_connector.wire import CallFailed

NEAR_NAMES = 6
PARTS = re.compile(r"[^\W\d_]+|\d+")
LAYER, COMPOSITE, ZONE_CATEGORY = "Layer", "Composite", "ZoneCategory"
KIND_WORDS = {
    LAYER: "layer",
    COMPOSITE: "composite",
    ZONE_CATEGORY: "zone category",
    "BuildingMaterial": "building material",
    "Profile": "profile",
    "Surface": "surface",
    "Line": "line type",
    "Fill": "fill",
}
LAYER_KEY, COMPOSITE_KEY = "ModelView_LayerName", "Construction_CompositeName"
ZONE_CATEGORY_KEY, ZONE_CATEGORY_CODE_KEY = "Zone_ZoneCategoryName", "Zone_ZoneCategoryCode"


@dataclass(frozen=True)
class Attribute:
    guid: str
    index: int
    name: str


@dataclass(frozen=True)
class AttributeList:
    kind: str
    attributes: tuple[Attribute, ...]

    @cached_property
    def by_reference(self) -> Mapping[str | int, Attribute]:
        return {one.index: one for one in self.attributes} | {one.guid: one for one in self.attributes}

    @cached_property
    def by_name(self) -> Mapping[str, Attribute]:
        return {one.name: one for one in self.attributes}

    def find(self, reference: Any) -> Attribute | None:
        if isinstance(reference, float) and reference.is_integer():
            reference = int(reference)
        return self.by_reference.get(reference) if isinstance(reference, str | int) else None

    def named(self, name: str) -> Attribute:
        found = self.by_name.get(name) or self.by_name.get(name.strip())
        if found is None:
            near = closest_names(name, self.by_name)
            hint = f" The closest names: {'; '.join(near)}." if near else ""
            raise CallFailed("invalid", f"There is no {KIND_WORDS[self.kind]} {name!r} in this project.{hint}")
        return found


def closest_names(wanted: str, names: Iterable[str]) -> list[str]:
    """The names to offer instead: those that hold the text, then those that share the most words and numbers."""
    text = folded(wanted).strip()
    words = set(PARTS.findall(text))

    def distance(name: str) -> tuple[bool, int, float]:
        known = folded(name)
        alike = difflib.SequenceMatcher(None, text, known).ratio()
        return not (text and text in known), -len(words & set(PARTS.findall(known))), -alike

    return sorted(names, key=distance)[:NEAR_NAMES]


async def read_attributes(archicad: ArchicadPort, kind: str) -> AttributeList:
    answer = await archicad.everything("attributes_get_attributes_by_type", {"attributeType": kind}, "attributes")
    return AttributeList(
        kind,
        tuple(
            Attribute(one["attributeId"]["guid"].upper(), one["index"], _printable(one["name"], one["index"]))
            for one in answer["attributes"]
            if "attributeId" in one
        ),
    )


async def read_composites(
    archicad: ArchicadPort, guids: Iterable[str], materials: AttributeList
) -> dict[str, CompositeBuild]:
    asked = {"attributeIds": [{"attributeId": {"guid": guid}} for guid in guids]}
    answer = await archicad.call("attributes_get_composite_attributes", asked)
    found = (one["compositeAttribute"] for one in answer["attributes"] if "compositeAttribute" in one)
    return {
        one["attributeId"]["guid"].upper(): CompositeBuild(
            one["name"],
            one["totalThickness"],
            tuple(_layer(skin["compositeSkin"], materials) for skin in one["compositeSkins"]),
            frozenset(one["useWith"]),
        )
        for one in found
    }


def _layer(skin: Mapping[str, Any], materials: AttributeList) -> Layer:
    material = materials.find(skin["buildingMaterialId"].get("attributeId", {}).get("guid", "").upper())
    return Layer(material.name if material else "", skin["thickness"], skin["isCore"])


def _printable(name: str, index: int) -> str:
    return "".join(one for one in name if one.isprintable()).strip() or f"#{index}"


@dataclass(frozen=True)
class AttributeProperty(Property):
    attribute: str = ""
    path: str = ""

    def written(self, value: Any) -> str:
        if not isinstance(value, str):
            raise CallFailed("invalid", f"{self.key} takes the name of a {KIND_WORDS[self.attribute]}.")
        return value


SETTABLE = {
    LAYER_KEY: (LAYER, "layerIndex"),
    COMPOSITE_KEY: (COMPOSITE, "compositeId"),
    ZONE_CATEGORY_KEY: (ZONE_CATEGORY, "categoryAttributeId"),
}


def with_attributes(catalogue: PropertyCatalogue, lists: Mapping[str, AttributeList]) -> PropertyCatalogue:
    settable = {
        key: _settable(catalogue, key, lists[kind], path) for key, (kind, path) in SETTABLE.items() if kind in lists
    }
    return replace(catalogue, by_key={**catalogue.by_key, **settable})


def _settable(catalogue: PropertyCatalogue, key: str, known: AttributeList, path: str) -> AttributeProperty:
    built_in = catalogue.get(key)
    alike = built_in or (catalogue.get(ZONE_CATEGORY_CODE_KEY) if key == ZONE_CATEGORY_KEY else None)
    return AttributeProperty(
        key=key,
        guid=built_in.guid if built_in else "",
        type="string",
        editable=True,
        label=alike.label if alike else KIND_WORDS[known.kind],
        options=tuple(known.by_name),
        attribute=known.kind,
        path=path,
        group=alike.group if alike else "",
        name=alike.name if alike else KIND_WORDS[known.kind],
    )

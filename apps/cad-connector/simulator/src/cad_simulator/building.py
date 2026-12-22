import math
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field, replace
from typing import Any
from uuid import UUID

from cad_simulator.properties import PROPERTIES, named_guid

FIRST_DOOR = "A1B2C3D4-0000-4000-8000-000000000001"
STOREY_HEIGHT = 3.0
WALL_LAYER, OPENING_LAYER, SLAB_LAYER, ZONE_LAYER, DRAWING_LAYER = 1, 2, 3, 4, 5
LAYERS = {
    WALL_LAYER: "Wände",
    OPENING_LAYER: "Öffnungen",
    SLAB_LAYER: "Decken",
    ZONE_LAYER: "Räume",
    DRAWING_LAYER: "Beschriftung",
}
HIDDEN_WORK_LAYER = 7
LAYERS |= {HIDDEN_WORK_LAYER: "Abbruch"}
COMPOSITES = {1: "AW 25 HLZ + 18 WDVS", 2: "AW 38 HLZ + 14 WDVS", 3: "IW 12cm HLZ"}
COMPOSITE_SKINS = {1: ((3, 0.18), (1, 0.25)), 2: ((3, 0.14), (1, 0.38)), 3: ((1, 0.12),)}
COMPOSITE_THICKNESS = {index: round(sum(one for _, one in skins), 6) for index, skins in COMPOSITE_SKINS.items()}
CORE_MATERIAL = 1
ZONE_CATEGORIES = {1: "Wohnen", 2: "Nasszelle", 3: "Verkehrsfläche"}
BUILDING_MATERIALS = {1: "Hochlochziegel", 2: "Stahlbeton", 3: "Mineralwolle"}
ATTRIBUTES = {
    "Layer": LAYERS,
    "Composite": COMPOSITES,
    "ZoneCategory": ZONE_CATEGORIES,
    "BuildingMaterial": BUILDING_MATERIALS,
}
IFC_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"
PROPERTY = {f"{one.group}/{one.name}": one.guid for one in PROPERTIES}


@dataclass(frozen=True)
class Story:
    index: int
    name: str
    level: float


@dataclass(frozen=True)
class Element:
    guid: str
    kind: str
    element_id: str
    story: int
    layer: int
    details: Mapping[str, Any]
    values: Mapping[str, Any] = field(default_factory=dict)
    stamp: int = 1
    hidden: bool = False

    @property
    def thickness(self) -> float:
        return self.details["begThickness"] if self.kind == "Wall" else self.details["thickness"]

    @property
    def area(self) -> float:
        corners = [(one["x"], one["y"]) for one in self.details["polygonOutline"]]
        pairs = zip(corners, corners[1:] + corners[:1], strict=True)
        return round(abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in pairs)) / 2, 6)

    @property
    def length(self) -> float:
        begin, end = self.details["begCoordinate"], self.details["endCoordinate"]
        return math.hypot(end["x"] - begin["x"], end["y"] - begin["y"])

    @property
    def volume(self) -> float:
        if self.kind == "Wall":
            return round(self.length * self.thickness * self.details["height"], 6)
        return round(self.area * self.thickness, 6)

    @property
    def ifc_global_id(self) -> str:
        number = UUID(self.guid).int
        return "".join(IFC_ALPHABET[(number >> shift) & 63] for shift in range(126, -1, -6))

    def with_details(self, **changes: Any) -> "Element":
        return replace(self, details={**self.details, **changes}, stamp=self.stamp + 1)

    def with_value(self, guid: str, value: Any) -> "Element":
        return replace(self, values={**self.values, guid: value})

    def without_value(self, guid: str) -> "Element":
        return replace(self, values={key: value for key, value in self.values.items() if key != guid})


def attribute_guid(kind: str, index: int) -> str:
    return named_guid(f"{kind}/{index}")


STORIES = (
    Story(-1, "Untergeschoss", -3.0),
    Story(0, "Erdgeschoss", 0.0),
    Story(1, "1. Obergeschoss", 3.0),
    Story(2, "2. Obergeschoss", 6.0),
)
OUTER = ((0.0, 0.0, 12.0, 0.0), (12.0, 0.0, 12.0, 10.0), (12.0, 10.0, 0.0, 10.0), (0.0, 10.0, 0.0, 0.0))
INNER = ((6.0, 0.0, 6.0, 10.0), (0.0, 5.0, 6.0, 5.0), (6.0, 5.0, 12.0, 5.0))
DOORS = (("inner", 0, 1.2, 0.8), ("inner", 1, 2.0, 0.9), ("inner", 2, 4.0, 0.9), ("outer", 0, 3.0, 1.0))
WINDOWS = ((0, 8.5, 1.6), (1, 2.5, 1.2), (1, 7.5, 1.2), (2, 3.0, 1.6), (2, 9.0, 1.6), (3, 5.0, 2.4))
ROOMS = (("Wohnküche", 0.0, 0.0), ("Zimmer", 6.0, 0.0), ("Bad", 0.0, 5.0), ("Schlafzimmer", 6.0, 5.0))
UNIT_WIDTH = 14.0


def _point(x: float, y: float) -> dict:
    return {"x": x, "y": y}


def _rectangle(x: float, y: float, width: float, depth: float) -> list[dict]:
    return [_point(x, y), _point(x + width, y), _point(x + width, y + depth), _point(x, y + depth)]


def offset_from_outside(place: str, thickness: float, composite: int | None = None) -> float:
    before_core = sum(one for material, one in COMPOSITE_SKINS.get(composite, ()) if material != CORE_MATERIAL)
    return round({"Outside": 0.0, "Center": thickness / 2, "CoreOutside": before_core}[place], 6)


def wall_details(
    line: tuple[float, float, float, float], level: float, height: float, thickness: float, place: str = "Outside"
) -> dict:
    return {
        "geometryType": "Straight",
        "begCoordinate": _point(line[0], line[1]),
        "endCoordinate": _point(line[2], line[3]),
        "zCoordinate": level,
        "height": height,
        "bottomOffset": 0.0,
        "offset": 0.0,
        "begThickness": thickness,
        "endThickness": thickness,
        "referenceLineLocation": place,
        "offsetFromOutside": offset_from_outside(place, thickness),
        "flipped": True,
        "structureType": "Basic",
        "buildingMaterialId": {"guid": attribute_guid("BuildingMaterial", 1)},
    }


def opening_details(owner: Element, at: float, width: float, height: float, sill: float, part: str) -> dict:
    part_id = {"guid": named_guid(f"part/{part}")}
    return {
        "libPart": {"name": part, "parentUnID": part_id, "ownUnID": part_id},
        "ownerElementId": {"guid": owner.guid},
        "ownerElementType": "Wall",
        "width": width,
        "height": height,
        "sillHeight": sill,
        "centerOffset": at,
        "reflected": False,
        "refSide": False,
        "oSide": False,
        "reveal": True,
        "revealDepthOffset": 0.0,
    }


def _zone_details(name: str, number: str, outline: list[dict], level: float) -> dict:
    return {
        "name": name,
        "numberStr": number,
        "categoryAttributeId": {"guid": attribute_guid("ZoneCategory", 1)},
        "stampPosition": outline[0],
        "isManual": True,
        "polygonOutline": outline,
        "zCoordinate": level,
        "height": STOREY_HEIGHT - 0.3,
        "bottomOffset": 0.0,
        "topOffset": 0.0,
        "relativeTopStory": 0,
        "floorThickness": 0.1,
        "roomLSize": 0.0,
        "contourLine": {},
        "coverFill": {},
        "surface": {},
        "polygonDisplay": "Net",
        "stampPen": {},
        "reducePercent": 0.0,
    }


@dataclass(frozen=True)
class Apartment:
    unit: int
    story: Story

    @property
    def shift(self) -> float:
        return self.unit * UNIT_WIDTH

    def label(self, letter: str, number: int) -> str:
        base = self.unit * 100 + (self.story.index + 1) * 20
        return f"{letter}-{base + number:02d}"

    def guid(self, kind: str, number: int) -> str:
        if (kind, self.unit, self.story.index, number) == ("Door", 0, 0, 1):
            return FIRST_DOOR
        return named_guid(f"{kind}/{self.unit}/{self.story.index}/{number}")

    def elements(self) -> Iterator[Element]:
        outer = [self._wall(at + 1, line, 0.38) for at, line in enumerate(OUTER)]
        inner = [self._wall(len(OUTER) + at + 1, line, 0.12) for at, line in enumerate(INNER)]
        yield from outer
        yield from inner
        yield from self._doors({"outer": outer, "inner": inner})
        yield from self._windows(outer)
        yield from self._rooms()
        outline = _rectangle(self.shift, 0.0, 12.0, 10.0)
        details = {
            "thickness": 0.25,
            "level": 0.0,
            "offsetFromTop": 0.0,
            "zCoordinate": self.story.level,
            "polygonOutline": outline,
            "holes": [],
            "structureType": "Basic",
            "buildingMaterialId": {"guid": attribute_guid("BuildingMaterial", 2)},
        }
        values = {PROPERTY["Brandschutz/Feuerwiderstand"]: "REI 60", PROPERTY["Material/Schichten"]: ("Stahlbeton",)}
        yield Element(self.guid("Slab", 1), "Slab", self.label("D", 1), self.story.index, SLAB_LAYER, details, values)

    def _wall(self, number: int, line: tuple[float, float, float, float], thickness: float) -> Element:
        moved = (line[0] + self.shift, line[1], line[2] + self.shift, line[3])
        values = {
            PROPERTY["Brandschutz/Feuerwiderstand"]: "REI 60" if thickness > 0.2 else "EI 30",
            PROPERTY["Material/Schichten"]: ("Putz", "Ziegel", "Putz"),
        }
        place = "Outside" if thickness > 0.2 else "Center"
        details = wall_details(moved, self.story.level, STOREY_HEIGHT - 0.25, thickness, place)
        return Element(
            self.guid("Wall", number), "Wall", self.label("W", number), self.story.index, WALL_LAYER, details, values
        )

    def _doors(self, walls: dict[str, list[Element]]) -> Iterator[Element]:
        for number, (side, at, offset, width) in enumerate(DOORS, start=1):
            details = opening_details(walls[side][at], offset, width, 2.1, 0.0, "Tür 29")
            values = {PROPERTY["Schallschutz/Schalldämmmaß"]: 32.5}
            if side == "outer":
                values[PROPERTY["Brandschutz/Feuerwiderstand"]] = "EI2 30-C"
            yield Element(
                self.guid("Door", number),
                "Door",
                self.label("T", number),
                self.story.index,
                OPENING_LAYER,
                details,
                values,
            )

    def _windows(self, outer: list[Element]) -> Iterator[Element]:
        for number, (at, offset, width) in enumerate(WINDOWS, start=1):
            details = opening_details(outer[at], offset, width, 1.4, 0.9, "Fenster 29")
            yield Element(
                self.guid("Window", number), "Window", self.label("F", number), self.story.index, OPENING_LAYER, details
            )

    def _rooms(self) -> Iterator[Element]:
        for number, (name, x, y) in enumerate(ROOMS, start=1):
            outline = _rectangle(x + self.shift + 0.1, y + 0.1, 5.8, 4.8)
            top = self.label("R", number)
            details = _zone_details(name, top.removeprefix("R-"), outline, self.story.level)
            yield Element(self.guid("Zone", number), "Zone", top, self.story.index, ZONE_LAYER, details)


def apartment_building(at_least: int = 1) -> dict[str, Element]:
    elements: dict[str, Element] = {}
    unit = 0
    while len(elements) < at_least:
        for story in STORIES:
            elements |= {one.guid: one for one in Apartment(unit, story).elements()}
        unit += 1
    return elements

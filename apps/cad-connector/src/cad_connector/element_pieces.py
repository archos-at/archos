import math
from collections.abc import Iterable, Mapping, Sequence
from itertools import pairwise
from typing import Any

from cad_connector.archicad_port import canonical
from cad_connector.attribute_names import COMPOSITE_KEY, LAYER_KEY
from cad_connector.property_catalogue import Property
from cad_connector.state_wire import hash_of
from cad_connector.wire import ElementRow

FORMAT = 1
UNITS_PER_METRE = 10_000
OFF_THE_EDGE = 0.637
NO_SURFACE = -1
EXPORTED, ONE_OF_A_LIST = "preview", "EnumeratedValue"
PLAIN_TEXT, LONG_TEXT, LABEL_CHARACTERS = "IfcLabel", "IfcText", 255
VALUE_TYPES = {
    "length": "IfcLengthMeasure",
    "area": "IfcAreaMeasure",
    "volume": "IfcVolumeMeasure",
    "angle": "IfcReal",
    "number": "IfcReal",
    "integer": "IfcInteger",
    "boolean": "IfcBoolean",
}
DECIMALS = 6

BUILT = (
    "Wall",
    "Column",
    "Beam",
    "Slab",
    "Roof",
    "Shell",
    "Mesh",
    "Stair",
    "Railing",
    "CurtainWall",
    "Morph",
    "Window",
    "Door",
    "Skylight",
    "Opening",
    "Zone",
)
FURNISHED = ("Object", "Lamp")


def office_properties(properties: Iterable[Property]) -> list[Property]:
    return [one for one in properties if one.custom or one.key in (LAYER_KEY, COMPOSITE_KEY)]


def piece_of(
    row: ElementRow,
    facts: Mapping[str, Mapping],
    office: Sequence[Property] = (),
    classified: Sequence[Mapping[str, str]] | None = None,
) -> dict:
    """What one element is, written so that the same element gives the same bytes at every reading."""
    details = facts["details"].get("details") or {}
    surfaces, bodies = _bodies(facts["geometry"])
    return {
        "format": FORMAT,
        "guid": row.guid,
        "type": row.type,
        "elementId": row.element_id,
        "story": row.story,
        "ifcType": facts["type"].get("ifcType") or None,
        "attributes": {
            one["name"]: one["value"] for one in facts["attributes"].get("ifcAttributes", ()) if one.get("value")
        },
        "properties": _properties(facts["properties"].get("ifcProperties", ()), row, office),
        "quantities": _quantities(facts["quantities"], details),
        "materials": _materials(facts["materials"]),
        "host": _host(facts),
        "surfaces": surfaces,
        "bodies": bodies,
        **({} if classified is None else {"classifications": sorted(classified, key=canonical)}),
    }


def content_hash(piece: Mapping) -> str:
    return hash_of(canonical(piece))


def _whole(value: float) -> int:
    """Rounds where nobody draws: at a plain half, the last digit of the kernel would decide between two hashes."""
    return math.floor(value * UNITS_PER_METRE + OFF_THE_EDGE)


def _properties(found: Sequence[Mapping], row: ElementRow, office: Sequence[Property]) -> list[dict]:
    kept = {
        (one["propertySetName"], one["name"]): (one["valueType"], one["value"], one["propertyType"] == ONE_OF_A_LIST)
        for one in found
        if one["source"] == EXPORTED and one["value"]
    }
    for one in office:
        if written := _written(one, row.values.get(one.key)):
            kept.setdefault((one.group, one.name), (*written, False))
    return [
        {"set": group, "name": name, "valueType": kind, "value": value, "enumerated": enumerated}
        for (group, name), (kind, value, enumerated) in sorted(kept.items())
    ]


def _written(prop: Property, value: Any) -> tuple[str, str] | None:
    if value is None or value in ("", []):
        return None
    if isinstance(value, list):
        text = "; ".join(_plain(one) for one in value)
    else:
        text = _plain(value)
        if prop.type in VALUE_TYPES:
            return VALUE_TYPES[prop.type], text
    return (PLAIN_TEXT if len(text) <= LABEL_CHARACTERS else LONG_TEXT), text


def _plain(value: Any) -> str:
    if isinstance(value, bool):
        return str(value)
    return repr(round(value, DECIMALS)) if isinstance(value, float) else str(value)


def _quantities(found: Mapping, details: Mapping) -> dict[str, float]:
    given = dict(found.get("quantities") or {})
    thickness = next((details[one] for one in ("begThickness", "thickness") if _is_number(details.get(one))), None)
    if thickness is not None:
        given["thickness"] = thickness
    return {name: _whole(value) / UNITS_PER_METRE for name, value in sorted(given.items()) if _is_number(value)}


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and math.isfinite(value)


def _materials(found: Mapping) -> list[str]:
    names = [one.get("buildingMaterialName") for one in found.get("bodies", ())]
    return list(dict.fromkeys(one for one in names if one))


def _host(facts: Mapping[str, Mapping]) -> str | None:
    details = facts["details"].get("details") or {}
    owner = details.get("ownerElementId") or facts.get("opening", {}).get("parentElementId")
    return owner["guid"].upper() if owner else None


def _bodies(geometry: Mapping) -> tuple[list[str], list[dict]]:
    found = geometry.get("bodies", ())
    surfaces = sorted({one["surfaceId"]["guid"].upper() for body in found for one in body["polygons"] if _painted(one)})
    index_of = {guid: at for at, guid in enumerate(surfaces)}
    bodies = [_body(one, index_of) for one in found]
    return surfaces, sorted((one for one in bodies if one["faces"]), key=canonical)


def _painted(polygon: Mapping) -> bool:
    return polygon.get("surfaceId") is not None


def _body(body: Mapping, index_of: Mapping[str, int]) -> dict:
    """Points and faces in an order of their own: the kernel numbers them anew each time it computes the body."""
    points = [tuple(_whole(one[axis]) for axis in "xyz") for one in body["vertices"]]
    order = {point: at for at, point in enumerate(sorted(set(points)))}
    faces = []
    for polygon in body["polygons"]:
        rings = [polygon["vertexIds"], *(hole["vertexIds"] for hole in polygon.get("holes", ()))]
        outline, *holes = [_ring([order[points[at]] for at in ring]) for ring in rings]
        if outline:
            surface = index_of[polygon["surfaceId"]["guid"].upper()] if _painted(polygon) else NO_SURFACE
            faces.append({"surface": surface, "rings": [outline, *sorted(one for one in holes if one)]})
    return {"points": [value for point in order for value in point], "faces": sorted(faces, key=canonical)}


def _ring(corners: list[int]) -> list[int]:
    distinct = [one for one, after in pairwise([*corners, *corners[:1]]) if one != after]
    if len(set(distinct)) < 3:
        return []
    first = distinct.index(min(distinct))
    return distinct[first:] + distinct[:first]

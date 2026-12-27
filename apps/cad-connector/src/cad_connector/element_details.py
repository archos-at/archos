import math
import re
from collections.abc import Callable, Iterable, Iterator, Mapping
from typing import Any

from cad_connector.asked_elements import as_elements
from cad_connector.instances import Instance
from cad_connector.step_schema import is_reference
from cad_connector.wire import ElementRow

DETAIL_FIELDS = ["elementId", "type", "id", "floorIndex", "layerIndex", "drawIndex", "details"]
HEAD_FIELDS = ("id", "floorIndex", "layerIndex", "drawIndex")
OF_THE_SHOWN_STORY = frozenset({"homeStoryDifference", "lookId"})
TOLERANCE = 1e-6
UNKNOWN = object()
ATTRIBUTE_KINDS = (
    (re.compile(r"^layer(Index|Id)$"), "Layer"),
    (re.compile(r"^lineTypeIndex$"), "Line"),
    (re.compile(r"^compositeId$"), "Composite"),
    (re.compile(r"^profileId$"), "Profile"),
    (re.compile(r"^categoryAttributeId$"), "ZoneCategory"),
    (re.compile(r"^buildingMaterialId$"), "BuildingMaterial"),
    (re.compile(r"[lL]ineTypeId$"), "Line"),
    (re.compile(r"^(fillId|sectionFillId)$"), "Fill"),
    (re.compile(r"^surfaceId$|Material(Id)?$"), "Surface"),
)
NUMBER_OF_ONE = "classIndex"
ANGLE = re.compile(r"[aA]ngle$|^slant(Alpha|Beta)$|^levelAngle$")
POINT_FIELDS = (
    "begCoordinate",
    "origin",
    "position",
    "coordinate",
    "anchorPosition",
    "referencePosition",
    "stampPosition",
    "endCoordinate",
    "midCoordinate",
    "pivotLine",
    "polygonOutline",
    "polygonCoordinates",
    "pivotPolygonOutline",
    "coordinates",
    "referenceLine",
    "holes",
    "sublines",
)
Point = tuple[float, float, float]
Mapped = Callable[[Point], Point]


async def read_details(instance: Instance, guids: Iterable[str]) -> dict[str, dict]:
    wanted = list(dict.fromkeys(guids))
    if not wanted:
        return {}
    asked = {"elements": as_elements(wanted), "fields": DETAIL_FIELDS, "readFromOtherDatabases": True}
    answer = await instance.archicad.everything("elements_get_details_of_elements", asked, "detailsOfElements")
    return dict(zip(wanted, map(_of_the_element, answer["detailsOfElements"]), strict=True))


def _of_the_element(node: Any) -> Any:
    if isinstance(node, dict):
        return {name: _of_the_element(one) for name, one in node.items() if name not in OF_THE_SHOWN_STORY}
    return [_of_the_element(one) for one in node] if isinstance(node, list) else node


def exists(detail: Mapping | None) -> bool:
    return detail is not None and "type" in detail


def row_of(guid: str, detail: Mapping) -> ElementRow:
    story = detail.get("floorIndex")
    return ElementRow(
        guid=guid,
        type=detail["type"],
        element_id=detail.get("id") or None,
        story=int(story) if isinstance(story, int | float) else None,
    )


def leaves_of(detail: Mapping | None) -> dict[str, Any]:
    if not exists(detail):
        return {}
    inner = detail.get("details")
    return flattened(inner if isinstance(inner, dict) else {}) | {
        name: detail[name] for name in HEAD_FIELDS if name in detail
    }


def flattened(node: Mapping, path: str = "") -> dict[str, Any]:
    leaves: dict[str, Any] = {}
    for name, value in node.items():
        at = f"{path}.{name}" if path else name
        if is_reference(value):
            leaves[at] = UNKNOWN
        elif isinstance(value, dict) and set(value) == {"guid"}:
            leaves[at] = _reference(value)
        elif isinstance(value, dict):
            leaves |= flattened(value, at)
        elif _is_numbered(value):
            leaves |= flattened({str(one[NUMBER_OF_ONE]): _besides_its_number(one) for one in value}, at)
        elif value is not None:
            leaves[at] = value
    return leaves


def _is_numbered(value: Any) -> bool:
    return (
        isinstance(value, list) and any(value) and all(isinstance(one, dict) and NUMBER_OF_ONE in one for one in value)
    )


def _besides_its_number(one: Mapping) -> dict:
    return {name: value for name, value in one.items() if name != NUMBER_OF_ONE}


def _reference(value: Mapping) -> Any:
    return value["guid"].upper() if isinstance(value["guid"], str) else UNKNOWN


def attribute_kind(path: str) -> str | None:
    names = path.split(".")
    name = names[-2] if names[-1] == "attributeId" and len(names) > 1 else names[-1]
    return next((kind for pattern, kind in ATTRIBUTE_KINDS if pattern.search(name)), None)


def attributes_in(node: Any, path: str = "") -> Iterator[tuple[str, str, Any]]:
    """Every attribute a node names, as its kind, where it stands, and the index or GUID."""
    if isinstance(node, list):
        for one in node:
            yield from attributes_in(one, path)
    elif isinstance(node, dict):
        for at, value in flattened(node, path).items():
            if isinstance(value, list):
                yield from attributes_in(value, at)
            elif (kind := attribute_kind(at)) and isinstance(value, str | int | float) and not isinstance(value, bool):
                yield kind, at, value


def is_angle(path: str) -> bool:
    return ANGLE.search(path.rpartition(".")[2]) is not None


def is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def same(wanted: Any, found: Any) -> bool:
    if is_number(wanted) and is_number(found):
        return math.isclose(wanted, found, rel_tol=1e-9, abs_tol=TOLERANCE)
    if isinstance(wanted, list) and isinstance(found, list):
        points = _outline(wanted), _outline(found)
        if None not in points:
            return _same_points(*points)
        return len(wanted) == len(found) and all(map(same, wanted, found))
    if isinstance(wanted, dict) and isinstance(found, dict):
        return all(name in found and same(value, found[name]) for name, value in wanted.items() if value is not None)
    return wanted == found


def is_outline(value: Any) -> bool:
    return isinstance(value, list) and _outline(value) is not None


def _outline(items: list) -> list[Point] | None:
    if not items or not all(isinstance(one, dict) and is_number(one.get("x")) and "y" in one for one in items):
        return None
    points = [(one["x"], one["y"], one.get("z", 0.0)) for one in items]
    return points[:-1] if len(points) > 1 and math.dist(points[0], points[-1]) < TOLERANCE else points


def _same_points(wanted: list[Point], found: list[Point]) -> bool:
    """The same outline, wherever it begins and whichever way round it runs."""
    if len(wanted) != len(found):
        return False
    size = len(wanted)
    ways = (found, found[::-1])
    return any(
        all(math.dist(wanted[at], way[(at + start) % size]) < TOLERANCE for at in range(size))
        for way in ways
        for start in range(size)
    )


def mapped(value: Any, move: Mapped) -> Any:
    if isinstance(value, list):
        return [mapped(one, move) for one in value]
    if not isinstance(value, dict):
        return value
    if is_number(value.get("x")) and is_number(value.get("y")):
        x, y, z = move((value["x"], value["y"], value.get("z", 0.0)))
        return {**value, "x": x, "y": y} | ({"z": z} if "z" in value else {})
    return {name: mapped(one, move) for name, one in value.items()}


def polygon_area(corners: list[dict]) -> float:
    pairs = zip(corners, corners[1:] + corners[:1], strict=True)
    return abs(sum(one["x"] * other["y"] - other["x"] * one["y"] for one, other in pairs)) / 2


def line_length(begin: Mapping, end: Mapping, arc_angle: float = 0.0) -> float:
    chord = math.hypot(end["x"] - begin["x"], end["y"] - begin["y"])
    bend = abs(arc_angle)
    return chord if bend < TOLERANCE else chord * (bend / 2) / math.sin(min(bend, 2 * math.pi - TOLERANCE) / 2)


def outer_face_of(leaves: Mapping[str, Any]) -> float | None:
    """How far the outer face of a wall is from its reference line; a profile places its body by its own drawing."""
    outside = leaves.get("offsetFromOutside")
    return outside if is_number(outside) and leaves.get("structureType") != "Profile" else None

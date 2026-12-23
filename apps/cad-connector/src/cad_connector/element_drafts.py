import math
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from typing import Any

from cad_connector.element_details import (
    POINT_FIELDS,
    TOLERANCE,
    UNKNOWN,
    Mapped,
    attribute_kind,
    flattened,
    is_angle,
    is_number,
    is_outline,
    leaves_of,
    mapped,
    same,
)

POSITION, SHIFT, ROTATION, MIRRORED = "position", "moveVector", "rotation", "mirrored"
AXES = ("x", "y", "z")
PLACES = ("begCoordinate", "origin", "position", "coordinate", "anchorPosition")
OUTLINES = ("polygonOutline", "polygonCoordinates", "coordinates")
WRAPPERS = ("details", "typeSpecificDetails", "meshData", "contourPolygon")
NOT_TOLD = "error"
OPTIONS = frozenset({"copy", "keepPosition", "allowOverlap"})
STRUCTURE = frozenset({"structureType", "buildingMaterialId", "compositeId", "profileId"})
TECHNICAL = frozenset({"drawIndex", "offsetFromOutside", "junctionSequence", "junctionOrder", "hasDoor", "hasWindow"})
TEXT, RAW_TEXT, RUNS = "text", "rawText", "runs"
FOLLOWS_THE_TEXT = frozenset({TEXT, RAW_TEXT, RUNS, "lines", "style.boxWidth", "style.boxHeight", "style.lineCount"})
OFFSET = "offset"
LAYER, LAYER_INDEX = "Layer", "layerIndex"
SIDES = frozenset({"flipped", "reflected", "isFlipped", "isMirrored", "refSide", "oSide"})
OTHER_NAMES = (
    ("thickness", "begThickness"),
    ("thickness", "endThickness"),
    ("coordinates", "origin"),
    ("coordinate", "position"),
    ("coordinate.z", "zCoordinate"),
    ("geometry.polygonCoordinates", "polygonOutline"),
    ("geometry.polygonArcs", "polygonArcs"),
    ("geometry.holes", "holes"),
    ("pivotLine.begCoordinate", "pivotLine.begin"),
    ("pivotLine.endCoordinate", "pivotLine.end"),
)


@dataclass(frozen=True)
class FieldChange:
    guid: str
    path: str
    action: str
    before: Any
    after: Any


@dataclass
class ElementDraft:
    guid: str
    kind: str
    before: dict[str, Any]
    after: dict[str, Any] = field(default_factory=dict)
    asked: dict[str, str] = field(default_factory=dict)
    shift: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    turned: float = 0.0
    mirrored: bool = False
    expected: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def of(cls, guid: str, detail: Mapping) -> "ElementDraft":
        before = leaves_of(detail)
        return cls(guid, detail["type"], before, dict(before))

    def copied(self) -> "ElementDraft":
        return ElementDraft(self.guid, self.kind, self.before, dict(self.after))

    def expect_thickness(self, thickness: float) -> None:
        for name in ("thickness", "begThickness", "endThickness"):
            if name in self.before:
                self.expected[name] = thickness

    def set(self, given: Mapping, action: str) -> None:
        for path, value in flattened(_unwrapped(given)).items():
            if path in OPTIONS:
                continue
            self.asked[path] = action
            for real in _real_paths(path, self.before):
                self.after[real] = value

    def move(self, vector: tuple[float, float, float]) -> None:
        self.shift = [one + other for one, other in zip(self.shift, vector, strict=True)]
        self._map(lambda point: tuple(one + other for one, other in zip(point, vector, strict=True)))
        if is_number(self.after.get("zCoordinate")):
            self.after["zCoordinate"] += vector[2]
        for axis, by in zip(AXES, vector, strict=True):
            if by:
                self.asked[f"{POSITION if self._shows(axis) else SHIFT}.{axis}"] = "modify"

    def turn(self, begin: Mapping, end: Mapping, origin: Mapping) -> None:
        angle = _direction(origin, end) - _direction(origin, begin)
        cos, sin = math.cos(angle), math.sin(angle)

        def turned(point):
            x, y = point[0] - origin["x"], point[1] - origin["y"]
            return origin["x"] + x * cos - y * sin, origin["y"] + x * sin + y * cos, point[2]

        self.turned += angle
        self._map(turned)
        self.asked[ROTATION] = "modify"

    def mirror(self, begin: Mapping, end: Mapping) -> None:
        dx, dy = end["x"] - begin["x"], end["y"] - begin["y"]
        size = dx * dx + dy * dy
        if not size:
            return

        def reflected(point):
            along = ((point[0] - begin["x"]) * dx + (point[1] - begin["y"]) * dy) / size
            foot = begin["x"] + along * dx, begin["y"] + along * dy
            return 2 * foot[0] - point[0], 2 * foot[1] - point[1], point[2]

        self.mirrored = not self.mirrored
        self._map(reflected)
        self.asked[MIRRORED] = "modify"

    @property
    def shows_model_values(self) -> bool:
        """Whether its text names a value of the model, so that it follows the model by itself."""
        return RAW_TEXT in self.before and _lines(self.before[RAW_TEXT]) != _lines(self.before.get(TEXT))

    @property
    def told(self) -> dict[str, str]:
        implied = {"structureType"} if self.asked.keys() & (STRUCTURE - {"structureType"}) else set()
        return {path: action for path, action in self.asked.items() if path not in implied}

    def changes(self) -> Iterator[FieldChange]:
        for path, action in self.told.items():
            before, after = self._value(path, self.before, False), self._value(path, self.after, True)
            if after is UNKNOWN or not same(after, before):
                yield FieldChange(self.guid, path, action, before, None if after is UNKNOWN else after)

    def took(self, path: str, now: Mapping[str, Any]) -> bool:
        name = path.split(".")[0]
        if name in (ROTATION, MIRRORED):
            return self._moved(now) and self._same_points(now)
        if name == SHIFT:
            return self._moved(now)
        if path == TEXT:
            return _lines(self.after[TEXT]) == _lines(now.get(RAW_TEXT, now.get(TEXT)))
        wanted = self._value(path, self.after, True)
        return wanted is not UNKNOWN and _same_but_for_full_turns(path, wanted, self._value(path, now, False))

    def is_shown(self, path: str, now: Mapping[str, Any]) -> bool:
        if path.split(".")[0] in (POSITION, SHIFT, ROTATION, MIRRORED, *STRUCTURE):
            return NOT_TOLD not in self.before
        return any(one in self.before or one in now for one in _real_paths(path, self.before))

    def found(self, path: str, now: Mapping[str, Any]) -> Any:
        return self._value(path, now, False)

    def surprises(self, now: Mapping[str, Any], announced: tuple[tuple[Any, Any], ...] = ()) -> list[FieldChange]:
        """What changed although nobody announced it: neither asked for, nor the same change under another name."""
        changes = list(self.changes())
        told = [(one.before, one.after) for one in changes] + list(announced)
        values = [after for _, after in told if isinstance(after, str)]
        steps = [after - before for before, after in told if is_number(before) and is_number(after)] + self.shift
        ours = {real for one in changes for real in _real_paths(one.path, self.before)}
        found = {}
        for path in dict.fromkeys([*self.before, *now]):
            before, after = self.before.get(path), now.get(path)
            if (
                path in ours
                or _same_but_for_full_turns(path, before, after)
                or (path in self.expected and same(self.expected[path], after))
                or self._follows(path)
            ):
                continue
            if after in values or _explained(before, after, [one for one in steps if one]):
                continue
            found[path] = FieldChange(self.guid, path, "modify", before, after)
        return list(_one_thickness(found).values())

    def _follows(self, path: str) -> bool:
        name = path.split(".")[0]
        if name in TECHNICAL:
            return True
        if name in STRUCTURE and self.asked.keys() & STRUCTURE:
            return True
        if path in FOLLOWS_THE_TEXT and self.asked.keys() & {TEXT, RUNS}:
            return True
        if attribute_kind(path) == LAYER and LAYER_INDEX in self.asked:
            return True
        if SHIFT in {one.split(".")[0] for one in self.asked}:
            return name in ("centerOffset", "sillHeight", "startPoint", "ownerElementId")
        turned = ROTATION in self.asked or MIRRORED in self.asked
        is_place = path.rpartition(".")[2] in AXES or is_outline(self.before.get(path))
        return turned and (is_place or name in SIDES or name == OFFSET or is_angle(path))

    def _shows(self, axis: str) -> bool:
        return _place(self.before, axis) is not None

    def _value(self, path: str, leaves: Mapping[str, Any], drafted: bool) -> Any:
        name, _, axis = path.partition(".")
        if name == SHIFT:
            return self.shift[AXES.index(axis)] if drafted else 0.0
        if name == ROTATION:
            return self.turned if drafted else 0.0
        if name == MIRRORED:
            return drafted and self.mirrored
        if name == POSITION and path not in self.before:
            return _place(leaves, axis)
        return leaves.get(_real_paths(path, self.before)[0])

    def _map(self, move: Mapped) -> None:
        points: dict[str, dict] = {}
        for path, value in self.after.items():
            if path.split(".")[0] not in POINT_FIELDS:
                continue
            if isinstance(value, list):
                self.after[path] = mapped(value, move)
            elif path[-2:] in (".x", ".y", ".z"):
                points.setdefault(path[:-2], {})[path[-1]] = value
        for path, point in points.items():
            if all(is_number(point.get(axis)) for axis in ("x", "y")):
                self.after |= {f"{path}.{axis}": value for axis, value in mapped(point, move).items()}

    def _moved(self, now: Mapping[str, Any]) -> bool:
        return any(not same(value, now.get(path)) for path, value in self.before.items() if path not in TECHNICAL)

    def _same_points(self, now: Mapping[str, Any]) -> bool:
        wanted, found = _corners(self.after), _corners(now)
        near = [min((math.dist(one, other) for other in found), default=math.inf) for one in wanted]
        return all(one < TOLERANCE * 10 for one in near)


def _same_but_for_full_turns(path: str, wanted: Any, found: Any) -> bool:
    if is_angle(path) and is_number(wanted) and is_number(found):
        return abs(math.sin((found - wanted) / 2)) < TOLERANCE
    return same(wanted, found)


def _lines(text: Any) -> list[str]:
    return str(text or "").splitlines()


def _place(leaves: Mapping[str, Any], axis: str) -> float | None:
    if axis == "z" and "zCoordinate" in leaves:
        return leaves["zCoordinate"]
    point = next((f"{name}.{axis}" for name in PLACES if f"{name}.{axis}" in leaves), None)
    if point:
        return leaves[point]
    outline = next((leaves[name] for name in OUTLINES if isinstance(leaves.get(name), list)), [])
    return min((one[axis] for one in outline if isinstance(one, dict) and is_number(one.get(axis))), default=None)


def _unwrapped(given: Mapping) -> dict:
    inner: dict = {}
    for name, value in given.items():
        if name == "elementId":
            continue
        inner |= _unwrapped(value) if name in WRAPPERS and isinstance(value, dict) else {name: value}
    return inner


def _real_paths(path: str, leaves: Mapping[str, Any]) -> tuple[str, ...]:
    if path in leaves:
        return (path,)
    found = []
    for given, real in OTHER_NAMES:
        renamed = real + path.removeprefix(given) if path == given or path.startswith(f"{given}.") else None
        if renamed in leaves:
            found.append(renamed)
    return tuple(found) or (path,)


def _direction(origin: Mapping, point: Mapping) -> float:
    return math.atan2(point["y"] - origin["y"], point["x"] - origin["x"])


def _corners(leaves: Mapping[str, Any]) -> list[tuple[float, float]]:
    ends = [
        (value, leaves[f"{path[:-2]}.y"])
        for path, value in leaves.items()
        if path in ("begCoordinate.x", "endCoordinate.x", "origin.x") and f"{path[:-2]}.y" in leaves
    ]
    outline = leaves.get("polygonOutline") or ()
    return [*ends, *((one["x"], one["y"]) for one in outline if isinstance(one, dict) and "x" in one)]


def _explained(before: Any, after: Any, steps: list[float]) -> bool:
    """A number that moved by what another announced number of the element moved by, or a list of such."""
    if is_number(before) and is_number(after):
        return same(before, after) or any(
            math.isclose(abs(after - before), abs(step), abs_tol=TOLERANCE * 10) for step in steps
        )
    if isinstance(before, list) and isinstance(after, list) and len(before) == len(after):
        return bool(steps) and all(_explained(one, other, steps) for one, other in zip(before, after, strict=True))
    if isinstance(before, dict) and isinstance(after, dict) and before.keys() == after.keys():
        return all(_explained(value, after[name], steps) for name, value in before.items())
    return same(before, after)


def _one_thickness(found: dict[str, FieldChange]) -> dict[str, FieldChange]:
    begin, end = found.get("begThickness"), found.get("endThickness")
    if begin is None or end is None or not (same(begin.before, end.before) and same(begin.after, end.after)):
        return found
    rest = {path: one for path, one in found.items() if path not in ("begThickness", "endThickness")}
    return {"thickness": FieldChange(begin.guid, "thickness", "modify", begin.before, begin.after), **rest}

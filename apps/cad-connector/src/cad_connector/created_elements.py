import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from cad_connector.attribute_names import COMPOSITE_KEY, LAYER_KEY, ZONE_CATEGORY_KEY
from cad_connector.build_up import STRUCTURE, STRUCTURE_OF
from cad_connector.element_details import exists, is_number, line_length, polygon_area, row_of, same
from cad_connector.element_drafts import ElementDraft
from cad_connector.shown_fields import ShownFields
from cad_connector.step_schema import is_reference
from cad_connector.wire import CallFailed, ChangeRow

TYPES = {
    "Hatches": "Hatch",
    "Meshes": "Mesh",
    "Polylines": "PolyLine",
    "LineElements": "Line",
    "AssociativeDimensions": "Dimension",
    "AssociativeDimensionsOnSection": "Dimension",
    "RailingsFromPolyline": "Railing",
    "FavoritesFromElements": "Favorite",
    "ViewsInViewMap": "View",
    "ZoneCategories": "ZoneCategory",
}
OPENINGS = {"CreateDoors": "door", "CreateWindows": "window"}
OWNER_WALL = "ownerWallId"
OWNERS = (OWNER_WALL, "ownerId", "parentElementId")
SIZES = ("width", "height", "depth", "sillHeight", "thickness")
NAMED = {
    "layerIndex": LAYER_KEY,
    "compositeId": COMPOSITE_KEY,
    "categoryAttributeId": ZONE_CATEGORY_KEY,
    "buildingMaterialId": "buildingMaterial",
    "profileId": "profile",
}
OUTLINES = ("polygonOutline", "polygonCoordinates", "coordinates")
OTHER_NAMES = {"thickness": "begThickness"}
FROM_TOOL = "fromToolSettings"
VERB = re.compile(r"^(Create|Insert|Place|RotateCopy|Copy|Duplicate|Clone)")
CREATED_ITEM = re.compile(r"^elements\[(\d+)\]\.elementId$")
FIT = 0.001


@dataclass(frozen=True)
class Creation:
    """One element a step makes: from what the step gives, or as a copy of an element there is."""

    step: int
    item: int
    type: str
    given: Mapping[str, Any]
    host: Mapping[str, Any] = field(default_factory=dict)
    original: Mapping[str, Any] | None = None
    place: Mapping[str, Any] | None = None
    from_tool: tuple[str, ...] = ()
    replaces: bool = False

    @property
    def story(self) -> int | None:
        source = self.original or self.given
        story = _first_number(source, "floorIndex", "floorInd")
        if story is None:
            story = _first_number(self.host, "floorIndex")
        return None if story is None else int(story)

    def row(self, shown: ShownFields) -> ChangeRow:
        source = self.original or self.given
        name = source.get("id") or self.given.get("name") or (self.type == "Label" and self.host.get("id"))
        return ChangeRow(
            guid=None,
            type=self.type,
            element_id=name if isinstance(name, str) else None,
            story=self.story,
            action="modify" if self.replaces else "create",
            after=self._size(shown) or None,
        )

    def _size(self, shown: ShownFields) -> dict[str, Any]:
        if self.original is not None:
            return {"copyOf": self.original.get("id") or self.type}
        size: dict[str, Any] = {}
        if self.host.get("id") and OWNER_WALL in self.given:
            size["hostWall"] = self.host["id"]
        begin, end = self.given.get("begCoordinate"), self.given.get("endCoordinate")
        if _is_point(begin) and _is_point(end):
            size["length"] = round(line_length(begin, end, self.given.get("arcAngle") or 0.0), 6)
        size |= {name: self.given[name] for name in SIZES if is_number(self.given.get(name))}
        if outline := self._outline():
            size["area"] = round(polygon_area(outline), 6)
        for path, name in NAMED.items():
            if value := shown.value(path, _plain(self.given.get(path))):
                size[name] = value
        if isinstance(self.given.get("text"), str):
            size["text"] = self.given["text"]
        if self.from_tool:
            size[FROM_TOOL] = [shown.name(one, self.type) for one in self.from_tool]
        return size

    def _outline(self) -> list[dict]:
        geometry = self.given.get("geometry")
        places = [self.given, geometry] if isinstance(geometry, dict) else [self.given]
        found = (place.get(name) for place in places for name in OUTLINES)
        corners = next((one for one in found if isinstance(one, list) and len(one) > 2), [])
        return corners if self.type != "PolyLine" and all(map(_is_point, corners)) else []

    def took(self, leaves: Mapping[str, Any]) -> bool:
        return not self.differing(leaves)

    def differing(self, leaves: Mapping[str, Any]) -> dict[str, Any]:
        """What the element there now has where the step asked for something else."""
        asked = {name: _plain(self.given.get(name)) for name in (*SIZES, *NAMED)}
        wrong = {}
        for name, value in asked.items():
            real = name if name in leaves else OTHER_NAMES.get(name, name)
            if value is None or same(value, leaves.get(real)):
                continue
            if real in leaves:
                wrong[name] = leaves[real]
            elif name in STRUCTURE_OF and STRUCTURE in leaves:
                wrong[STRUCTURE] = leaves[STRUCTURE]
        return wrong


def _plain(value: Any) -> Any:
    if isinstance(value, dict):
        guid = value.get("guid")
        return guid.upper() if isinstance(guid, str) else None
    return value


def _is_point(value: Any) -> bool:
    return isinstance(value, dict) and is_number(value.get("x")) and is_number(value.get("y"))


def _first_number(given: Mapping[str, Any], *names: str) -> float | None:
    return next((given[name] for name in names if is_number(given.get(name))), None)


def created_type(title: str) -> str:
    made = VERB.sub("", title)
    return TYPES.get(made, made.removesuffix("s"))


def host_guids(items: Iterable[Mapping]) -> list[str]:
    return [guid for guid in map(_plain, map(_owner, items)) if guid]


def host_or_own_guid(item: Mapping) -> str | None:
    return _plain(_owner(item)) or _plain(item.get("elementId"))


def _owner(item: Mapping) -> Any:
    return next((item[name] for name in OWNERS if item.get(name)), None)


def host_of(item: Mapping, details: Mapping[str, dict], made: Mapping[int, Sequence[Any]]) -> dict[str, Any]:
    """What an opening goes into or a label belongs to: an element of the model, or one an earlier step makes."""
    owner = _owner(item)
    if not is_reference(owner):
        detail = details.get(_plain(owner))
        return detail if exists(detail) else {}
    path = CREATED_ITEM.match(str(owner["resultOf"].get("path")))
    try:
        found = made[owner["resultOf"]["commandIndex"]][int(path[1])] if path else {}
    except (LookupError, TypeError):
        return {}
    return found if isinstance(found, dict) else {}


def refuse_opening_outside(
    said: str, title: str, item: Mapping, host: Mapping[str, Any], drafts: Mapping[str, ElementDraft]
) -> None:
    kind, owner = OPENINGS[title], _plain(item.get("ownerWallId"))
    if not host:
        if is_reference(item.get("ownerWallId")):
            return
        raise CallFailed("invalid", f"{said}: ownerWallId {owner} is no element of this project.")
    if "type" in host and host["type"] != "Wall":
        raise CallFailed("invalid", f"{said}: a {kind} goes into a wall, but {owner} is a {host['type']}.")
    length = _wall_length(host, drafts.get(owner))
    at, half = item.get("centerOffset"), (_first_number(item, "width") or 0.0) / 2
    if length is None or not is_number(at) or (half - FIT <= at <= length - half + FIT):
        return
    label = f"Wall {host.get('id') or owner or ''}".strip()
    size = f" that is {half * 2:g} m wide" if half else ""
    raise CallFailed(
        "invalid",
        f"{said}: a {kind}{size} with its centre at {at:g} m does not fit into {label}, which is {length:.2f} m long.",
    )


def _wall_length(host: Mapping[str, Any], draft: ElementDraft | None) -> float | None:
    if draft is not None:
        ends = [{axis: draft.after.get(f"{end}.{axis}") for axis in "xy"} for end in ("begCoordinate", "endCoordinate")]
        arc = draft.after.get("arcAngle")
    else:
        ends = [host.get("begCoordinate"), host.get("endCoordinate")]
        arc = host.get("arcAngle")
    return line_length(*ends, arc if is_number(arc) else 0.0) if all(map(_is_point, ends)) else None


def copy_of(step: int, item: int, detail: Mapping, place: Mapping[str, Any]) -> Creation:
    row = row_of("", detail)
    return Creation(step, item, row.type, {}, original=detail, place=place)

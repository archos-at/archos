import math
from uuid import uuid4

from cad_simulator import composites, reading
from cad_simulator.archicad import FLOOR_PLAN, Archicad, CommandError
from cad_simulator.attributes import (
    BRICK,
    BUILDING_MATERIALS,
    CONCRETE,
    DRAWING_LAYER,
    WOOL,
    attribute_guid,
)
from cad_simulator.building import Element
from cad_simulator.properties import named_guid
from cad_simulator.windows import box, draw, hatch, label, open_detail

SKINS_ARE_BODIES_SINCE = 28
ALONG_THE_WALL = 1e-9
MATERIAL_NAMES = {attribute_guid("BuildingMaterial", index): name for index, name in BUILDING_MATERIALS.items()}
Line = tuple[tuple[float, float], tuple[float, float]]
Stretch = tuple[float, float]


def cut_polygons(archicad: Archicad, given: dict) -> dict:
    plane = given["cutPlane"]
    if plane["axisX"]["z"] or plane["axisY"]["z"] != 1:
        raise CommandError("The simulator cuts with upright planes only.")
    guids = reading.given_guids(given["elements"])
    return {"cutPolygons": [{"bodies": _bodies(archicad, archicad.element(guid), plane)} for guid in guids]}


def _bodies(archicad: Archicad, element: Element, plane: dict) -> list[dict]:
    if element.kind not in ("Wall", "Slab"):
        return []
    layers = _layers(archicad, element)
    if archicad.version < SKINS_ARE_BODIES_SINCE:
        layers = [("", round(sum(thickness for _, thickness in layers), 6))]
    cut = _wall_pieces if element.kind == "Wall" else _slab_pieces
    bodies = []
    for index, (material, boxes) in enumerate(cut(element, layers, plane)):
        named = {"buildingMaterialName": material} if material else {}
        polygons = [{"polygonOutline": box(*sides), "holes": []} for sides in boxes]
        area = sum((right - left) * (high - low) for left, low, right, high in boxes)
        if polygons:
            bodies.append({"bodyIndex": index, **named, "area": area, "polygons": polygons})
    return bodies


def _material(named: dict) -> str:
    return MATERIAL_NAMES[named["guid"].upper()]


def _layers(archicad: Archicad, element: Element) -> list[tuple[str, float]]:
    if element.details["structureType"] != "Composite":
        return [(_material(element.details["buildingMaterialId"]), element.thickness)]
    skins = composites.of(archicad, element.details["compositeId"]["guid"])["compositeSkins"]
    return [
        (_material(one["buildingMaterialId"]["attributeId"]), one["thickness"])
        for one in (skin["compositeSkin"] for skin in skins)
    ]


def _wall_pieces(element: Element, layers: list, plane: dict) -> list[tuple[str, list]]:
    own = element.details
    begin, end = ((own[name]["x"], own[name]["y"]) for name in ("begCoordinate", "endCoordinate"))
    length = math.dist(begin, end)
    way = ((end[0] - begin[0]) / length, (end[1] - begin[1]) / length)
    inwards = (-way[1], way[0]) if own["flipped"] else (way[1], -way[0])
    low = own["zCoordinate"] + own["bottomOffset"]
    done, pieces = -own["offsetFromOutside"], []
    for material, thickness in layers:
        foot = [
            (begin[0] + way[0] * at + inwards[0] * into, begin[1] + way[1] * at + inwards[1] * into)
            for at, into in ((0, done), (length, done), (length, done + thickness), (0, done + thickness))
        ]
        pieces.append((material, [(a, low, b, low + own["height"]) for a, b in _crossed(foot, plane)]))
        done += thickness
    return pieces


def _slab_pieces(element: Element, layers: list, plane: dict) -> list[tuple[str, list]]:
    outline = [(one["x"], one["y"]) for one in element.details["polygonOutline"]]
    top, pieces = element.details["zCoordinate"], []
    for material, thickness in layers:
        pieces.append((material, [(a, top - thickness, b, top) for a, b in _crossed(outline, plane)]))
        top -= thickness
    return pieces


def _crossed(outline: list[tuple[float, float]], plane: dict) -> list[Stretch]:
    """Where an endless line on the plan runs inside an outline, measured from the base point of the plane."""
    base, way = plane["basePoint"], plane["axisX"]
    seen = [
        (
            (x - base["x"]) * way["x"] + (y - base["y"]) * way["y"],
            (y - base["y"]) * way["x"] - (x - base["x"]) * way["y"],
        )
        for x, y in outline
    ]
    met = []
    for (along, away), (next_along, next_away) in zip(seen, [*seen[1:], seen[0]], strict=True):
        if (away > ALONG_THE_WALL) != (next_away > ALONG_THE_WALL):
            met.append(along + (next_along - along) * away / (away - next_away))
    return [(round(a, 6), round(b, 6)) for a, b in zip(*[iter(sorted(met))] * 2, strict=True)]


def all_elements(archicad: Archicad, given: dict) -> dict:
    asked = [one["databaseId"]["guid"].upper() for one in given.get("databases", [])] or [FLOOR_PLAN]
    unknown = [guid for guid in asked if guid != FLOOR_PLAN and guid not in archicad.windows]
    found = [one.guid for guid in asked if guid not in unknown for one in shown(archicad, guid) if not one.former]
    answer: dict = {"elements": reading.element_ids(found)}
    if "databases" in given:
        missing = CommandError("The database does not exist.").as_item()
        answer["executionResultForDatabases"] = [
            {"success": False, **missing} if guid in unknown else {"success": True} for guid in asked
        ]
    return answer


def by_criteria(archicad: Archicad, given: dict) -> dict:
    """In a section the elements it cuts and the markers in it, on the plan the elements and the section lines."""
    asked = [one["databaseId"]["guid"].upper() for one in given.get("databases", [])] or [FLOOR_PLAN]
    seen = [one for window in asked for one in shown(archicad, window) if not (one.former or one.hidden)]
    found = [one for one in seen if one.kind in given["types"]]
    answer = {"count": len(found), "elements": reading.element_ids(one.guid for one in found[: given.get("limit")])}
    return answer | ({"executionResultForDatabases": [{"success": True}] * len(asked)} if "databases" in given else {})


def shown(archicad: Archicad, window: str) -> list[Element]:
    drawn = [one for one in archicad.elements.values() if one.window == window]
    if window not in archicad.windows:
        return [one for one in archicad.elements.values() if one.window not in archicad.windows]
    if archicad.windows[window].kind != "Section":
        return drawn
    line = _line_of(archicad, window)
    return [one for one in archicad.elements.values() if _bodies(archicad, one, _plane(line))] + drawn


def _line_of(archicad: Archicad, window: str) -> list[dict]:
    lines = (one for one in archicad.elements.values() if one.kind == "CutPlane")
    return next(one.details["mainCoordinates"] for one in lines if one.values["window"] == window)


def _plane(line: list[dict]) -> dict:
    length = math.dist(*((one["x"], one["y"]) for one in line))
    way = {axis: (line[1][axis] - line[0][axis]) / length for axis in ("x", "y")}
    return {"basePoint": line[0], "axisX": way}


def section_details(archicad: Archicad, given: dict) -> dict:
    lines = [archicad.element(guid) for guid in reading.given_guids(given["elements"])]
    return {
        "detailsOfElements": [
            {"name": one.details["name"], "id": one.details["idStr"], "databaseId": {"guid": one.values["window"]}}
            for one in lines
        ]
    }


def axis_lines(archicad: Archicad, given: dict) -> dict:
    return {"gridElements": [_axis(name, begin, end) for name, (begin, end) in archicad.axes.items()]}


def _axis(name: str, begin: tuple[float, float], end: tuple[float, float]) -> dict:
    ends = [{"x": x, "y": y} for x, y in (begin, end)]
    return {
        "elementId": {"guid": attribute_guid("Axis", ord(name[0]))},
        "variation": "Grid",
        "floorIndex": 0,
        "layerIndex": DRAWING_LAYER,
        "pos": ends[0],
        "angle": math.atan2(end[1] - begin[1], end[0] - begin[0]),
        "length": math.dist(begin, end),
        "begCoordinate": ends[0],
        "endCoordinate": ends[1],
        "xRatio": 1.0,
        "yRatio": 1.0,
        "useXYFixSize": False,
        "level": 0.0,
        "libInd": 1,
        "libraryPartName": "Rasterelement",
        "parameters": [{"name": "AC_MarkerText_1", "displayName": "Bezeichnung", "type": "String", "value": name}],
    }


def cut_section(archicad: Archicad, line: Line, number: str = "A", name: str = "Schnitt") -> str:
    window = open_detail(archicad, number, name, "Section")
    ends = [{"x": x, "y": y} for x, y in line]
    way = _plane(ends)["axisX"]
    details = {
        "name": name,
        "idStr": number,
        "mainCoordinates": ends,
        "depthCoordinates": [],
        "startCoordinate": ends[0],
        "endCoordinate": ends[1],
        "viewDirection": {"x": -way["y"], "y": way["x"]},
    }
    archicad.put(Element(str(uuid4()).upper(), "CutPlane", "", 0, DRAWING_LAYER, details, {"window": window}))
    return window


def mark_detail(archicad: Archicad, section: str, detail: str, sides: tuple[float, float, float, float]) -> None:
    shows = archicad.windows[detail]
    details = {
        "basePoint": {"x": sides[0], "y": sides[1]},
        "angle": 0.0,
        "markerId": {"guid": named_guid(f"marker/{detail}")},
        "isHorizontalMarker": True,
        "isWindowOpened": False,
        "constructionElementsOnly": False,
        "detailName": shows.name,
        "detailIdStr": shows.number,
        "clipPolygon": box(*sides),
        "linkData": {"sourceMarker": True},
    }
    archicad.put(Element(str(uuid4()).upper(), "Detail", "", 0, DRAWING_LAYER, details, window=section))


FLOOR_JOINT = (
    ("wall below", BRICK, (0.0, 2.2, 0.25, 2.75)),
    ("wall above", BRICK, (0.0, 3.0, 0.25, 3.6)),
    ("slab", CONCRETE, (0.0, 2.75, 1.22, 3.0)),
    ("facade insulation", WOOL, (-0.2, 2.2, 0.0, 3.6)),
)
FLOOR_JOINT_MARKER = (-0.28, 2.2, 1.22, 3.6)


def draw_floor_joint(archicad: Archicad, number: str = "D-07", name: str = "Deckenanschluss") -> tuple[str, dict]:
    """
    18 cm of facade insulation in the model, 20 in the detail cut out of its section. As in Archicad a section counts
    from the origin of the model, wherever its line starts, and a detail from the middle of its marker, heights kept.
    """
    composite = {"compositeId": {"guid": attribute_guid("Composite", 1)}, "structureType": "Composite"}
    outer = [one for one in archicad.elements.values() if one.kind == "Wall" and one.element_id in ("W-21", "W-41")]
    for one in outer:
        thick = {
            "begThickness": 0.43,
            "endThickness": 0.43,
            "offsetFromOutside": 0.18,
            "referenceLineLocation": "CoreOutside",
        }
        archicad.put(one.with_details(**composite, **thick))
    archicad.axes = {"A": ((0.0, 0.0), (12.0, 0.0))}
    section = cut_section(archicad, ((5.0, -1.18), (5.0, 12.0)))
    window = open_detail(archicad, number, name)
    mark_detail(archicad, section, window, FLOOR_JOINT_MARKER)
    middle = (FLOOR_JOINT_MARKER[0] + FLOOR_JOINT_MARKER[2]) / 2
    drawn = {}
    for part, material, (left, low, right, high) in FLOOR_JOINT:
        sides = (left - middle, low, right - middle, high)
        material_id = {"guid": attribute_guid("BuildingMaterial", material)}
        drawn[part] = draw(
            archicad, "Hatch", hatch({"coordinates": box(*sides), "buildingMaterialId": material_id}), window
        )
    end = {"x": -0.48 - middle, "y": 3.3}
    places = {"begCoordinate": {"x": -0.1 - middle, "y": 3.3}, "midCoordinate": end, "endCoordinate": end}
    drawn["label"] = draw(archicad, "Label", label({"text": "Mineralwolle 20 cm", **places}), window)
    return window, drawn

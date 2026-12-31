import math
from collections.abc import Callable, Iterable

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.attributes import NAME_OF, named_guid
from cad_simulator.building import Element
from cad_simulator.ifc_export import FIRE_RATING, global_id
from cad_simulator.reading import given_guids
from cad_simulator.schema_check import quantity_names

IFC_TYPES = {"Wall": "IfcWall", "Door": "IfcDoor", "Window": "IfcWindow", "Slab": "IfcSlab", "Zone": "IfcSpace"}
PLASTER, GLASS = named_guid("Surface/1"), named_guid("Surface/2")
SURFACES = {PLASTER: ("Putz weiß", (0.95, 0.95, 0.93), 0), GLASS: ("Glas", (0.6, 0.8, 0.9), 70)}
OPENINGS = ("Door", "Window")
OPENING_DEPTH = 0.06
GEOREFERENCE_NAMES = ("crsName", "description", "geodeticDatum", "verticalDatum", "mapProjection", "mapZone")


def _of_each(archicad: Archicad, given: dict, read: Callable[[Element], dict]) -> list[dict]:
    answers = []
    for guid in given_guids(given["elements"]):
        try:
            answers.append(read(archicad.element(guid)))
        except CommandError as error:
            answers.append(error.as_item())
    return answers


def _named(element: Element) -> dict:
    return {"elementId": {"guid": element.guid}}


def ifc_types(archicad: Archicad, given: dict) -> dict:
    return {
        "elementIFCTypes": _of_each(
            archicad,
            given,
            lambda one: {
                **_named(one),
                "ifcType": IFC_TYPES[one.kind],
                "typeObjectIFCType": f"{IFC_TYPES[one.kind]}Type",
            },
        )
    }


def ifc_attributes(archicad: Archicad, given: dict) -> dict:
    def read(element: Element) -> dict:
        name = element.details["name"] if element.kind == "Zone" else element.element_id
        values = {"GlobalId": ("IfcGloballyUniqueId", element.ifc_global_id), "Name": ("IfcLabel", name)}
        listed = [{"name": key, "value": value, "valueType": kind} for key, (kind, value) in values.items()]
        return {**_named(element), "ifcAttributes": [*listed, {"name": "Description", "valueType": "IfcText"}]}

    return {"elementIFCAttributes": _of_each(archicad, given, read)}


def ifc_properties(archicad: Archicad, given: dict) -> dict:
    def read(element: Element) -> dict:
        rating = element.values.get(FIRE_RATING)
        exported = {
            "name": "FireRating",
            "value": rating,
            "source": "preview",
            "valueType": "IfcLabel",
            "propertyType": "SingleValue",
            "propertySetName": f"Pset_{element.kind}Common",
        }
        return {**_named(element), "ifcProperties": [exported] if isinstance(rating, str) else []}

    return {"elementIFCProperties": _of_each(archicad, given, read)}


def quantities(archicad: Archicad, given: dict) -> dict:
    def read(element: Element) -> dict:
        if element.kind in OPENINGS:
            raise CommandError(f"Quantities are not supported for this element type: {element.kind}")
        names = quantity_names(element.kind)
        size = archicad.areas_kept.get(element.guid, element.area) if element.kind == "Zone" else element.volume
        known = {"area": size, "netArea": size} if element.kind == "Zone" else {"volume": size, "grossVolume": size}
        known |= _surfaces(archicad, element)
        return {"type": element.kind, "quantities": dict.fromkeys(names, 0) | known, "composites": []}

    return {"quantitiesOfElements": _of_each(archicad, given, read)}


def _surfaces(archicad: Archicad, element: Element) -> dict[str, float]:
    if element.kind == "Slab":
        return dict.fromkeys(("topSurface", "bottomSurface", "grossTopSurface", "grossBottomSurface"), element.area)
    if element.kind != "Wall":
        return {}
    cut = [one.details for one in archicad.elements.values() if one.kind in OPENINGS and _is_in(one, element)]
    gross = round(element.length * element.details["height"], 6)
    net = round(gross - sum(one["width"] * one["height"] for one in cut), 6)
    return {
        "referenceSideSurface": net,
        "oppositeSideSurface": net,
        "grossReferenceSideSurface": gross,
        "grossOppositeSideSurface": gross,
    }


def body_materials(archicad: Archicad, given: dict) -> dict:
    def read(element: Element) -> dict:
        material = element.details.get("buildingMaterialId")
        if material is None:
            return {"bodies": [{"bodyIndex": 0}]}
        return {"bodies": [{"bodyIndex": 0, "buildingMaterialName": NAME_OF[material["guid"].upper()]}]}

    return {"bodyMaterials": _of_each(archicad, given, read)}


def geometry(archicad: Archicad, given: dict) -> dict:
    return {"geometries3D": _of_each(archicad, given, lambda one: {"bodies": [_body(archicad, one)]})}


def _body(archicad: Archicad, element: Element) -> dict:
    if element.kind == "Wall":
        cut = [one for one in archicad.elements.values() if one.kind in OPENINGS and _is_in(one, element)]
        return _wall(element, cut)
    if element.kind in OPENINGS:
        details = element.details
        wall = archicad.element(details["ownerElementId"]["guid"])
        begin, half = details["centerOffset"] - details["width"] / 2, OPENING_DEPTH / 2
        corners = _along(wall, begin, begin + details["width"], half)
        bottom = wall.details["zCoordinate"] + details["sillHeight"]
        return _prism(corners, bottom, bottom + details["height"], GLASS if element.kind == "Window" else PLASTER)
    level, corners = element.details["zCoordinate"], [(one["x"], one["y"]) for one in element.details["polygonOutline"]]
    if element.kind == "Zone":
        return _prism(corners, level, level + element.details["height"], PLASTER)
    return _prism(corners, level - element.thickness, level, PLASTER)


def _is_in(opening: Element, wall: Element) -> bool:
    return opening.details["ownerElementId"]["guid"].upper() == wall.guid


def _along(wall: Element, begin: float, end: float, half: float) -> list[tuple[float, float]]:
    start, stop = wall.details["begCoordinate"], wall.details["endCoordinate"]
    turn = math.atan2(stop["y"] - start["y"], stop["x"] - start["x"])
    along, across = (math.cos(turn), math.sin(turn)), (-math.sin(turn), math.cos(turn))
    return [
        (start["x"] + far * along[0] + side * across[0], start["y"] + far * along[1] + side * across[1])
        for far, side in ((begin, -half), (end, -half), (end, half), (begin, half))
    ]


def _wall(wall: Element, openings: Iterable[Element]) -> dict:
    """One closed solid: doors are notches in the lower edge of its face, windows are holes through it."""
    height = wall.details["height"]
    outline, holes = [(0.0, 0.0)], []
    for one in sorted(openings, key=lambda opening: opening.details["centerOffset"]):
        begin = one.details["centerOffset"] - one.details["width"] / 2
        end, sill = begin + one.details["width"], one.details["sillHeight"]
        lintel = sill + one.details["height"]
        if sill > 0:
            holes.append([(begin, sill), (begin, lintel), (end, lintel), (end, sill)])
        else:
            outline += [(begin, 0.0), (begin, lintel), (end, lintel), (end, 0.0)]
    outline += [(wall.length, 0.0), (wall.length, height), (0.0, height)]
    return _pushed_through(wall, [outline, *holes])


def _pushed_through(wall: Element, rings: list[list[tuple[float, float]]]) -> dict:
    half, bottom = wall.thickness / 2, wall.details["zCoordinate"]
    vertices, fronts, backs, sides = [], [], [], []
    for ring in rings:
        first, count = len(vertices), len(ring)
        for far, up in ring:
            front, _, back, _ = _along(wall, far, far, half)
            vertices += [{"x": x, "y": y, "z": bottom + up} for x, y in (front, back)]
        fronts.append([first + 2 * at for at in range(count)])
        backs.append([first + 2 * at + 1 for at in reversed(range(count))])
        for at in range(count):
            here, following = first + 2 * at, first + 2 * ((at + 1) % count)
            sides.append({"vertexIds": [following, here, here + 1, following + 1]})
    faces = [{"vertexIds": one, "holes": [{"vertexIds": hole} for hole in holes]} for one, *holes in (fronts, backs)]
    return {"vertices": vertices, "polygons": [face | {"surfaceId": {"guid": PLASTER}} for face in (*faces, *sides)]}


def _prism(corners: list[tuple[float, float]], bottom: float, top: float, surface: str) -> dict:
    count = len(corners)
    sides = [[at, (at + 1) % count, (at + 1) % count + count, at + count] for at in range(count)]
    faces = [list(reversed(range(count))), list(range(count, 2 * count)), *sides]
    return {
        "vertices": [{"x": x, "y": y, "z": z} for z in (bottom, top) for x, y in corners],
        "polygons": [{"vertexIds": one, "surfaceId": {"guid": surface}} for one in faces],
    }


def surfaces(archicad: Archicad, given: dict) -> dict:
    return {
        "surfaces": [_surface(at, one["attributeId"]["guid"].upper()) for at, one in enumerate(given["attributeIds"])]
    }


def _surface(at: int, guid: str) -> dict:
    if guid not in SURFACES:
        return CommandError("The attribute does not exist.").as_item()
    name, color, transparency = SURFACES[guid]
    return {
        "attributeId": {"guid": guid},
        "index": at + 1,
        "name": name,
        "surfaceColor": dict(zip(("red", "green", "blue"), color, strict=True)),
        "transparency": transparency,
    }


def spatial_structure(archicad: Archicad, given: dict) -> dict:
    def thing(kind: str, name: str) -> dict:
        return {"ifcType": kind, "globalId": global_id(name), "hashValue": 1}

    elements = _of_each(
        archicad,
        {"elements": given.get("elements", [])},
        lambda one: {
            **_named(one),
            "storyIndex": one.story,
            "story": thing("IfcBuildingStorey", f"storey/{one.story}"),
        },
    )
    top = {name: thing(f"Ifc{name.capitalize()}", name) for name in ("project", "site", "building")}
    return {**top, "elements": elements}


def geo_location(archicad: Archicad, given: dict) -> dict:
    return {
        "projectLocation": {"longitude": 16.37, "latitude": 48.21, "altitude": 171.0, "north": math.pi / 2},
        "surveyPoint": {
            "position": {"eastings": 0.0, "northings": 0.0, "elevation": 0.0},
            "positionInProject": {"x": 0.0, "y": 0.0, "z": 0.0},
            "geoReferencingParameters": {
                **dict.fromkeys(GEOREFERENCE_NAMES, ""),
                "xAxisAbscissa": 1.0,
                "xAxisOrdinate": 0.0,
                "scale": 1.0,
            },
        },
    }

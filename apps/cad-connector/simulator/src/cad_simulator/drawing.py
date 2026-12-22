import math
import re
from collections.abc import Callable, Sequence
from itertools import pairwise
from uuid import uuid4

from cad_simulator.archicad import FLOOR_PLAN, Archicad, CommandError
from cad_simulator.building import DRAWING_LAYER, LAYERS, PROPERTY, STORIES, Element
from cad_simulator.properties import NOT_AVAILABLE, UNDEFINED, display_text, named_guid
from cad_simulator.reading import details_of_elements, given_guids, property_for

SUCCESS = {"success": True}
SCALE = 100
FIRE_AUTOTEXT = f"<PROPERTY-{PROPERTY['Brandschutz/Feuerwiderstand']}>"
AUTOTEXT = re.compile(r"<PROPERTY-([0-9A-F-]{36})>")
FAVORITES = {"Label": {"Türschild": FIRE_AUTOTEXT}, "Dimension": {"Maßkette": None}}
RUN = {"penIndex": 1, "fontIndex": 135, "fontName": "Arial Western", "bold": False, "italic": False}
STYLE = {**RUN, "height": 2.0, "angle": 0.0, "anchor": "LeftBottom", "fixedSize": True}
DIMENSION_LOOK = {
    "elevationOrigin": "ProjectZero",
    "elevationMarker": {},
    "linePen": 1,
    "marker": {"type": "SlashLine45", "pen": 1, "size": 2},
    "textPlacement": {"method": "Classic"},
    "textHeight": 2,
    "textPen": 1,
    "textFrame": False,
    "textStyle": {},
    "defaultWitnessForm": "Fix",
    "defaultWitnessVal": 0.25,
    "staticDimension": False,
    "onlyDimensionText": False,
    "openingHeightsInChain": False,
    "openingHeightsNominal": False,
    "layeredElementDimensions": {},
    "textBox": {},
}
CHARACTER_WIDTH, LINE_HEIGHT = 1.2, 3.0
Point = dict[str, float]


def anchor(archicad: Archicad, element: Element) -> Point:
    details = element.details
    if element.kind in ("Door", "Window"):
        wall = archicad.element(details["ownerElementId"]["guid"])
        start, end = wall.details["begCoordinate"], wall.details["endCoordinate"]
        part = details["centerOffset"] / wall.length
        return {axis: start[axis] + (end[axis] - start[axis]) * part for axis in ("x", "y")}
    return dict(details.get("begCoordinate") or details["polygonOutline"][0])


def new_label(
    archicad: Archicad, story: int, owner: Element | None, raw: str | None, at: Point, layer: int = DRAWING_LAYER
) -> Element:
    details = {
        "begCoordinate": at,
        "midCoordinate": at,
        "endCoordinate": at,
        "hasLeaderLine": False,
        "labelClass": "Symbol" if raw is None else "Text",
        "leaderLine": {"hasLeaderLine": False},
    }
    if raw is not None:
        details |= {"rawText": raw, "style": STYLE, "runs": [RUN]}
    if owner is not None:
        details |= {"ownerElementId": {"guid": owner.guid}, "ownerElementType": owner.kind}
    return Element(str(uuid4()).upper(), "Label", "", story, layer, details)


def drawn_details(archicad: Archicad, given: dict) -> dict:
    answer = details_of_elements(archicad, given)
    for one in answer["detailsOfElements"]:
        details = one.get("details", {})
        if "rawText" in details:
            one["details"] = details | _shown_text(archicad, details)
        elif one.get("type") == "Dimension":
            one["details"] = _dimension_details(details)
    return answer


def _dimension_details(details: dict) -> dict:
    line = {"appearance": "Linear", "direction": details["direction"], "witnessPointCount": len(details["points"])}
    return DIMENSION_LOOK | line | {"dimensionLinePosition": details["points"][0]["coordinate"]}


def _shown_text(archicad: Archicad, details: dict) -> dict:
    owner = archicad.elements.get(details.get("ownerElementId", {}).get("guid"))
    text = AUTOTEXT.sub(lambda found: _value(owner, found[1]), details["rawText"])
    lines = text.split("\n")
    size = {
        "boxWidth": max(map(len, lines)) * CHARACTER_WIDTH,
        "boxHeight": len(lines) * LINE_HEIGHT,
        "lineCount": len(lines),
    }
    runs = [{**one, "text": text} for one in details["runs"]]
    return {"text": text, "lines": lines, "runs": runs, "style": details["style"] | size}


def _value(owner: Element | None, guid: str) -> str:
    prop = property_for(guid)
    value = NOT_AVAILABLE if owner is None else prop.read(owner)
    return "#" if value in (NOT_AVAILABLE, UNDEFINED) else display_text(prop, value)


def _each(archicad: Archicad, items: Sequence[dict], step: str, change: Callable[[Archicad, dict], dict]) -> list[dict]:
    before, results = archicad.elements, []
    for one in items:
        try:
            results.append(change(archicad, one))
        except CommandError as error:
            results.append(error.as_item())
    archicad.undoable(step, before)
    return results


def _executed(results: list[dict]) -> dict:
    return {"executionResults": [{"success": False, **one} if "error" in one else one for one in results]}


def _editable(archicad: Archicad, given: dict, kind: str) -> Element:
    element = archicad.element(given["elementId"]["guid"])
    if element.kind != kind:
        raise CommandError(f"The element is not a {kind.lower()}.")
    if element.hidden:
        raise CommandError("The element cannot be edited: its layer is hidden.")
    return element


def modify_labels(archicad: Archicad, given: dict) -> dict:
    return _executed(_each(archicad, given["labelsWithDetails"], "ModifyLabels", _modify_label))


def _modify_label(archicad: Archicad, given: dict) -> dict:
    label = _editable(archicad, given, "Label")
    if "rawText" not in label.details:
        raise CommandError("The text of a symbol label cannot be changed.")
    runs = given.get("runs") or [{**label.details["runs"][0], "text": given["text"]}]
    raw = "".join(one["text"] for one in runs)
    styles = [{key: value for key, value in one.items() if key != "text"} for one in runs]
    archicad.put(label.with_details(rawText=raw, runs=styles))
    return SUCCESS


def create_labels(archicad: Archicad, given: dict) -> dict:
    database = given.get("databaseId", {}).get("guid", "").upper()
    if database != FLOOR_PLAN and archicad.window != "FloorPlan":
        raise CommandError("Labels cannot be placed in the current window.")
    return {"elements": _each(archicad, given["labelsData"], "Create Label", _create_label)}


def _create_label(archicad: Archicad, given: dict) -> dict:
    owner = archicad.element(given["parentElementId"]["guid"])
    if owner.hidden:
        raise CommandError("The label cannot be created: the layer of its element is hidden.")
    raw = given.get("text") or _favorite("Label", given.get("favoriteName"))
    layer = _layer(given)
    label = new_label(archicad, owner.story, owner, raw, anchor(archicad, owner), layer)
    archicad.put(label)
    return {"elementId": {"guid": label.guid}}


def _favorite(kind: str, name: str | None) -> str | None:
    if name is not None and name not in FAVORITES[kind]:
        raise CommandError(f"There is no favorite {name}.")
    return FAVORITES[kind].get(name)


def _layer(given: dict) -> int:
    layer = given.get("layerIndex", DRAWING_LAYER)
    if layer not in LAYERS:
        raise CommandError("The layer does not exist.")
    return layer


def _shifted(one: Point, other: Point, sign: int) -> Point:
    return {axis: one[axis] + sign * other[axis] for axis in ("x", "y")}


def new_dimension(
    archicad: Archicad,
    story: int,
    points: Sequence[tuple[Point, Element | None]],
    direction: Point,
    texts: dict[int, str] | None = None,
) -> Element:
    held = [
        {
            "coordinate": at,
            "base": base and base.guid,
            "offset": base and _shifted(at, anchor(archicad, base), -1),
            "customText": (texts or {}).get(index),
        }
        for index, (at, base) in enumerate(points)
    ]
    details = {"direction": direction, "points": held}
    return Element(str(uuid4()).upper(), "Dimension", "", story, DRAWING_LAYER, details)


def create_dimensions(archicad: Archicad, given: dict) -> dict:
    if archicad.window != "FloorPlan":
        raise CommandError("Dimensions cannot be placed in the current window.")
    name = "Create Associative Dimensions"
    return {"elements": _each(archicad, given["dimensionsData"], name, _create_dimension)}


def _create_dimension(archicad: Archicad, given: dict) -> dict:
    _favorite("Dimension", given.get("favoriteName"))
    points = []
    for one in given["witnessPoints"]:
        base = archicad.element(one["elementId"]["guid"]) if "elementId" in one else None
        if base is not None and base.hidden:
            raise CommandError("The dimension cannot be attached: the layer of an element is hidden.")
        points.append((one["coordinate"], base))
    dimension = new_dimension(archicad, int(given.get("floorIndex", 0)), points, given["direction"])
    archicad.put(dimension)
    return {"elementId": {"guid": dimension.guid}}


def modify_dimensions(archicad: Archicad, given: dict) -> dict:
    name = "Modify Associative Dimensions"
    return _executed(_each(archicad, given["dimensionsWithDetails"], name, _modify_dimension))


def _modify_dimension(archicad: Archicad, given: dict) -> dict:
    dimension = _editable(archicad, given, "Dimension")
    points = list(dimension.details["points"])
    for one in given["witnessPointTexts"]:
        points[one["index"]] = points[one["index"]] | {"customText": one.get("customText")}
    archicad.put(dimension.with_details(points=points))
    return SUCCESS


def dimension_data(archicad: Archicad, given: dict) -> dict:
    return {"dimensionsData": [_dimension(archicad, guid) for guid in given_guids(given["elements"])]}


def _dimension(archicad: Archicad, guid: str) -> dict:
    element = archicad.elements.get(guid)
    if element is None or element.kind != "Dimension":
        return CommandError("The element is not a linear dimension.").as_item()
    held, direction = element.details["points"], element.details["direction"]
    places = [_followed(archicad, one) for one in held]
    along = [(at["x"] * direction["x"] + at["y"] * direction["y"]) / math.hypot(*direction.values()) for at in places]
    lengths = [0.0, *(after - before for before, after in pairwise(along))]
    points = [_witness_point(archicad, one, at, length) for one, at, length in zip(held, places, lengths, strict=True)]
    return {"elementId": {"guid": guid}, "direction": direction, "appearance": "Linear", "witnessPoints": points}


def _followed(archicad: Archicad, point: dict) -> Point:
    base = archicad.elements.get(point["base"])
    return point["coordinate"] if base is None else _shifted(anchor(archicad, base), point["offset"], 1)


def _witness_point(archicad: Archicad, point: dict, at: Point, length: float) -> dict:
    typed = point["customText"]
    shown = {
        "coordinate": at,
        "dimensionValue": length,
        "content": "MeasuredValue" if typed is None else "CustomText",
        "customText": f"{length:.2f}" if typed is None else typed,
    }
    base = {"baseElementId": {"guid": point["base"]}} if point["base"] in archicad.elements else {}
    return shown | base


def favorites_by_type(archicad: Archicad, given: dict) -> dict:
    return {"favorites": list(FAVORITES.get(given["elementType"], {}))}


def attributes_by_type(archicad: Archicad, given: dict) -> dict:
    if given["attributeType"] != "Layer":
        raise CommandError("The simulator only lists layers.")
    return {
        "attributes": [
            {"attributeId": {"guid": named_guid(f"layer/{index}")}, "index": index, "name": name, "modificationTime": 1}
            for index, name in LAYERS.items()
        ]
    }


def drawing_scale(archicad: Archicad, given: dict) -> dict:
    return {"scale": SCALE}


def draw_ground_floor(archicad: Archicad) -> dict[str, str]:
    named = {one.element_id: one for one in archicad.elements.values() if one.story == STORIES[1].index}

    def label(owner: str | None, raw: str | None, at: Point | None = None) -> Element:
        element = named.get(owner)
        return new_label(archicad, 0, element, raw, at or anchor(archicad, element))

    def chain(places: Sequence[float], bases: Sequence[str | None], texts: dict[int, str] | None = None) -> Element:
        points = [({"x": x, "y": 0.0}, named.get(base)) for x, base in zip(places, bases, strict=True)]
        return new_dimension(archicad, 0, points, {"x": 1.0, "y": 0.0}, texts)

    drawn = {f"label of {door}": label(door, FIRE_AUTOTEXT) for door in ("T-21", "T-22", "T-23")}
    drawn |= {f"label of {window}": label(window, None) for window in ("F-21", "F-22", "F-23", "F-24")}
    drawn["typed label"] = label("T-24", "EI2 30-C")
    drawn["lost label"] = label(None, "siehe Detail 4", {"x": 40.0, "y": 40.0})
    drawn["note over it"] = label("W-21", "Bestand", {"x": 40.1, "y": 40.1})
    drawn["whole chain"] = chain((0.0, 6.0, 12.0), ("W-24", "W-25", "W-22"))
    drawn["loose chain"] = chain((0.0, 6.0, 12.0), ("W-24", None, "W-22"), {2: "6,05"})
    for one in drawn.values():
        archicad.put(one)
    return {name: one.guid for name, one in drawn.items()}

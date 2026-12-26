from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from uuid import uuid4

from cad_simulator import drawing, writing
from cad_simulator.archicad import FLOOR_PLAN, Archicad, CommandError
from cad_simulator.attributes import CONCRETE, DRAWING_LAYER, LAYERS, WOOL, attribute_guid
from cad_simulator.building import Element
from cad_simulator.properties import named_guid
from cad_simulator.reading import element_ids

SUCCESS = {"success": True}
SEEN_ELSEWHERE_SINCE = 29
TEXT_STYLE = {"penIndex": 1, "fontName": "Arial Western", "height": 2.5, "anchor": "LeftTop"}
KEPT_AS_GIVEN = ("favoriteName", "id", "floorInd", "floorIndex", "layerIndex", "drawIndex", "coordinate")
Point = dict[str, float]


@dataclass(frozen=True)
class Window:
    kind: str
    number: str
    name: str

    @property
    def shown_as(self) -> str:
        """GetDatabases says Detail and GetContainingDatabases says Details."""
        return "Details" if self.kind == "Detail" else self.kind


def databases(archicad: Archicad, given: dict) -> dict:
    wanted = given.get("types")
    return {
        "databases": [
            {"type": one.kind, "databaseId": {"guid": guid}, "name": one.name, "referenceId": one.number}
            for guid, one in archicad.windows.items()
            if wanted is None or one.kind in wanted
        ]
    }


def all_elements(archicad: Archicad, given: dict) -> dict:
    asked = [one["databaseId"]["guid"].upper() for one in given.get("databases", [])] or [FLOOR_PLAN]
    unknown = [guid for guid in asked if guid != FLOOR_PLAN and guid not in archicad.windows]
    found = [one.guid for one in archicad.elements.values() if _window(archicad, one) in asked and not one.former]
    answer: dict = {"elements": element_ids(found)}
    if "databases" in given:
        missing = CommandError("The database does not exist.").as_item()
        answer["executionResultForDatabases"] = [
            {"success": False, **missing} if guid in unknown else SUCCESS for guid in asked
        ]
    return answer


def _window(archicad: Archicad, element: Element) -> str:
    return element.window if element.window in archicad.windows else FLOOR_PLAN


def details(archicad: Archicad, given: dict) -> dict:
    answer = drawing.drawn_details(archicad, given)
    if archicad.version >= SEEN_ELSEWHERE_SINCE or given.get("readFromOtherDatabases"):
        return answer
    for one in answer["detailsOfElements"]:
        element = archicad.elements.get(one.get("elementId", {}).get("guid", ""))
        if element and element.window in archicad.windows and element.window != archicad.window and "details" in one:
            one["details"] = {"fromOtherDatabase": True}
    return answer


def _hatch(given: dict) -> dict:
    return {"zCoordinate": 0.0, "contourPenIndex": 1, **given}


def _line(given: dict) -> dict:
    return {"zCoordinate": 0.0, "linePenIndex": 1, "lineCategory": "Drafting", **given}


def _circle(given: dict) -> dict:
    return {**_line(given), "angle": 0.0, "ratio": 1.0, "reflected": False}


def _text(given: dict) -> dict:
    style = {**TEXT_STYLE, **given.get("style", {}), "height": given.get("height", TEXT_STYLE["height"])}
    position = given.get("position") or {axis: given["coordinate"][axis] for axis in ("x", "y")}
    return {
        "text": given.get("text", ""),
        "position": position,
        "angle": style.get("angle", 0.0),
        "height": style["height"],
        "pen": style["penIndex"],
        "justification": style.get("justification", "Left"),
        "zCoordinate": 0.0,
        "style": style,
        "paragraphCount": 1,
    }


def _label(given: dict) -> dict:
    line = {"hasLeaderLine": True, **given.get("leaderLine", {})}
    return {
        "labelClass": "Text",
        "rawText": given.get("text", ""),
        "runs": [drawing.RUN],
        "style": {**drawing.STYLE, **given.get("style", {})},
        "leaderLine": line,
        "hasLeaderLine": line["hasLeaderLine"],
        **{name: given[name] for name in ("begCoordinate", "midCoordinate", "endCoordinate")},
    }


def _creates(kind: str, items: str, drawn: Callable[[dict], dict], elsewhere: Callable | None = None) -> Callable:
    """A handler that draws in the window `databaseId` names, and on the plan as `elsewhere` does."""

    def create(archicad: Archicad, given: dict) -> dict:
        database = given.get("databaseId", {}).get("guid", "").upper()
        if database not in archicad.windows:
            if elsewhere is not None:
                return elsewhere(archicad, given)
            if database not in ("", FLOOR_PLAN):
                raise CommandError("Failed to switch to the given database.")
        before = archicad.elements
        created = [draw(archicad, kind, drawn(one), database or "FloorPlan", one) for one in given[items]]
        archicad.undoable(f"Create {kind}", before)
        return {"elements": [{"elementId": {"guid": guid}} for guid in created]}

    return create


def draw(archicad: Archicad, kind: str, details: Mapping, window: str, given: Mapping | None = None) -> str:
    given = given or {}
    layer = given.get("layerIndex", DRAWING_LAYER)
    if layer not in LAYERS:
        raise CommandError("The layer does not exist.")
    own = {name: value for name, value in details.items() if name not in KEPT_AS_GIVEN}
    guid = str(uuid4()).upper()
    archicad.put(Element(guid, kind, given.get("id", ""), 0, layer, own, window=window))
    return guid


def _modifies(kind: str, items: str, changed: Callable[[Element, dict], dict]) -> Callable:
    def modify(archicad: Archicad, given: dict) -> dict:
        before, results = archicad.elements, []
        for one in given[items]:
            try:
                element = archicad.element(one["elementId"]["guid"])
                if element.kind != kind:
                    raise CommandError(f"The element is not a {kind}.")
                if element.hidden:
                    raise CommandError("The element cannot be edited: its layer is hidden.")
                named = {name: value for name, value in one.items() if name != "elementId"}
                archicad.put(element.with_details(**changed(element, named)))
                results.append(SUCCESS)
            except CommandError as error:
                results.append({"success": False, **error.as_item()})
        archicad.undoable(f"Modify {kind}", before)
        return {"executionResults": results}

    return modify


def _changed_outline(element: Element, given: dict) -> dict:
    """The polygon is replaced as a whole: arcs and holes that are not given are gone."""
    if "coordinates" not in given:
        return given
    return {name: [] for name in ("arcs", "holes") if name in element.details} | given


def _changed_text(element: Element, given: dict) -> dict:
    style = {**element.details["style"], **given.get("style", {})}
    return {**{name: given[name] for name in ("text", "position") if name in given}, "style": style}


def modify_labels(archicad: Archicad, given: dict) -> dict:
    """The place of a label drawn in a window moves with its leader line; its text changes as on the plan."""
    before, wanted = archicad.elements, given["labelsWithDetails"]
    places = ("begCoordinate", "midCoordinate", "endCoordinate")
    worded = [one for one in wanted if "text" in one or "runs" in one]
    answers = iter(drawing.modify_labels(archicad, {"labelsWithDetails": worded})["executionResults"])
    results = []
    for one in wanted:
        answer = next(answers) if one in worded else SUCCESS
        moved = {name: one[name] for name in places if name in one}
        if answer["success"] and moved:
            archicad.put(archicad.element(one["elementId"]["guid"]).with_details(**moved))
        results.append(answer)
    if archicad.undo_steps and archicad.undo_steps[-1].before is before:
        archicad.undo_steps.pop()
    archicad.undoable("ModifyLabels", before)
    return {"executionResults": results}


create_hatches = _creates("Hatch", "hatchesData", _hatch, writing.create_hatches)
create_lines = _creates("Line", "linesData", _line)
create_polylines = _creates("PolyLine", "polylinesData", _line)
create_circles = _creates("Circle", "circlesData", _circle)
create_texts = _creates("Text", "textsData", _text)
create_labels = _creates("Label", "labelsData", _label, drawing.create_labels)
modify_hatches = _modifies("Hatch", "hatchesWithDetails", _changed_outline)
modify_polylines = _modifies("PolyLine", "polylinesWithDetails", _changed_outline)
modify_texts = _modifies("Text", "textsWithDetails", _changed_text)


def _outline(*corners: tuple[float, float]) -> list[Point]:
    return [{"x": x, "y": y} for x, y in corners]


def _box(left: float, low: float, right: float, high: float) -> list[Point]:
    return _outline((left, low), (right, low), (right, high), (left, high))


ROOF_EDGE = (
    (
        "concrete",
        CONCRETE,
        _outline((0, 0), (1.8, 0), (1.8, -0.3), (2, -0.3), (2, 0.8), (1.8, 0.8), (1.8, 0.22), (0, 0.22)),
    ),
    ("roof insulation", WOOL, _box(0, 0.22, 1.8, 0.4)),
    ("facade insulation", WOOL, _box(2, -0.3, 2.16, 0.8)),
)
ROOF_LABELS = (
    ("Dämmung 18 cm", (0.9, 0.31), (0.9, 1.0)),
    ("Stahlbeton 22 cm", (1.2, 0.11), (1.2, 1.07)),
    ("WDVS 16 cm", (2.08, 0.48), (2.3, 0.5)),
)


def open_detail(archicad: Archicad, number: str, name: str, kind: str = "Detail") -> str:
    guid = named_guid(f"window/{number}/{name}")
    archicad.windows = {**archicad.windows, guid: Window(kind, number, name)}
    return guid


def draw_roof_edge(archicad: Archicad, number: str = "D-04", name: str = "Attika") -> tuple[str, dict[str, str]]:
    """A roof edge at 1:10 in a detail window: what the person has drawn before anybody asks."""
    window = open_detail(archicad, number, name)
    drawn = {
        part: draw(
            archicad,
            "Hatch",
            _hatch(
                {"coordinates": outline, "buildingMaterialId": {"guid": attribute_guid("BuildingMaterial", material)}}
            ),
            window,
        )
        for part, material, outline in ROOF_EDGE
    }
    for text, tip, at in ROOF_LABELS:
        end = {"x": at[0], "y": at[1]}
        places = {"begCoordinate": {"x": tip[0], "y": tip[1]}, "midCoordinate": end, "endCoordinate": end}
        drawn[text] = draw(archicad, "Label", _label({"text": text, **places}), window)
    drawn["drip edge"] = draw(
        archicad, "Line", _line({"begCoordinate": {"x": 1.78, "y": 0.8}, "endCoordinate": {"x": 2.2, "y": 0.8}}), window
    )
    return window, drawn


def shown_in(archicad: Archicad, window: str) -> Sequence[Element]:
    return [one for one in archicad.elements.values() if one.window == window]


def renamed(archicad: Archicad, window: str, name: str) -> None:
    archicad.windows = {**archicad.windows, window: replace(archicad.windows[window], name=name)}

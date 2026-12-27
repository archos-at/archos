import re
from collections.abc import Iterable
from pathlib import Path
from uuid import uuid4

from cad_simulator.archicad import BAD_PARAMETERS, FLOOR_PLAN, MODEL_3D, Archicad, CommandError, Highlight
from cad_simulator.building import STORIES, Element
from cad_simulator.ifc_export import building_ifc
from cad_simulator.office_files import files_of, never_replaced
from cad_simulator.picture import facade_base64, facade_png
from cad_simulator.reading import element_ids, given_guids

WINDOW_SIZE = (1600, 1000)
TRANSLATORS = ("Allgemeiner Austausch", "Reference View IFC4")
NEVER_CAPTURED = -1
SUCCESS = {"success": True}

WINDOWS = {"FloorPlan": FLOOR_PLAN, "3DModel": MODEL_3D, "Section": "5E3C1A70-51D2-4C8B-9C55-0A7B9F0D2E11"}
REFUSED_COMMAND = -2130312312
BAD_DATABASE = -2130313110
MASTER_LAYOUT = (
    "The current window is a master layout, which cannot be saved as an image: Archicad would write another window "
    "instead. Activate a layout that uses this master layout and save that one (see ChangeWindow)."
)
NOT_SAVED = (
    "Failed to save the current window as an image: the current window cannot be saved as a picture (only model, "
    "layout and 3D windows can), or the file cannot be written."
)
NOT_IN_3D = ("Label", "Dimension", "Hatch", "Text", "Zone")
WHOLE_PLAN = {"xMin": -20.0, "yMin": -20.0, "xMax": 60.0, "yMax": 40.0}
CLOSE_UP = {"xMin": 2.0, "yMin": 1.0, "xMax": 6.0, "yMax": 4.0}


def _failure(message: str, code: int = BAD_PARAMETERS) -> dict:
    return {"success": False, **CommandError(message, code).as_item()}


def selected_elements(archicad: Archicad, given: dict) -> dict:
    return {"elements": element_ids(archicad.selection)}


def change_selection(archicad: Archicad, given: dict) -> dict:
    added, removed = given.get("addElementsToSelection", []), given.get("removeElementsFromSelection", [])
    answers = []
    for guid in given_guids(added):
        if not _is_in_window(archicad, guid):
            answers.append(_failure("The element cannot be selected."))
            continue
        archicad.selection = tuple(dict.fromkeys((*archicad.selection, guid)))
        answers.append(SUCCESS)
    gone = set(given_guids(removed))
    archicad.selection = tuple(guid for guid in archicad.selection if guid not in gone)
    return {
        "executionResultsOfAddToSelection": answers,
        "executionResultsOfRemoveFromSelection": [SUCCESS for _ in removed],
    }


def deselect_all(archicad: Archicad, given: dict) -> dict:
    archicad.selection = ()
    return SUCCESS


def highlight(archicad: Archicad, given: dict) -> dict:
    guids = given_guids(given["elements"])
    if len(guids) != len(given["highlightedColors"]):
        return _failure("The number of colors does not match the number of elements.")
    others = given.get("nonHighlightedColor") if archicad.version > 25 else None
    colors = {guid: tuple(color) for guid, color in zip(guids, given["highlightedColors"], strict=True)}
    archicad.highlight = Highlight(colors, tuple(others) if others and guids else None)
    return SUCCESS


def zoom(archicad: Archicad, given: dict) -> dict:
    visible = [guid for guid in given_guids(given["elements"]) if _is_in_window(archicad, guid)]
    if not visible:
        return _failure("None of the elements could be selected.")
    archicad.zoomed_to = tuple(visible)
    if archicad.window != "3DModel":
        archicad.areas[archicad.window] = CLOSE_UP
    return SUCCESS


def set_zoom(archicad: Archicad, given: dict) -> dict:
    if archicad.window == "3DModel":
        return _failure("The zoom of a 3D window cannot be set.")
    archicad.areas[archicad.window] = given["zoomBox"]
    return SUCCESS


def plan_views(archicad: Archicad, given: dict) -> dict:
    if archicad.window == "3DModel":
        return {"transformations": []}
    return {"transformations": [{"zoom": archicad.areas.get(archicad.window, WHOLE_PLAN), "rotation": 0}]}


def containing_databases(archicad: Archicad, given: dict) -> dict:
    windows = [archicad.element(guid).window for guid in given_guids(given["elements"])]
    return {"databases": [_database(archicad, one) for one in windows]}


def _database(archicad: Archicad, window: str) -> dict:
    if drawn := archicad.windows.get(window):
        return {"databaseId": {"guid": window}, "windowType": drawn.shown_as, "name": drawn.name}
    return {"databaseId": {"guid": WINDOWS[window]}, "windowType": window, "name": ""}


def projection(archicad: Archicad, given: dict) -> dict:
    if not archicad.is_perspective:
        return {"isPersp": False}
    return {"isPersp": True, "perspective": dict(archicad.camera)}


def set_projection(archicad: Archicad, given: dict) -> dict:
    """The window goes on showing the former picture until it is rebuilt."""
    archicad.camera = dict(given["perspective"])
    archicad.is_perspective = True
    return SUCCESS


def rebuild(archicad: Archicad, given: dict) -> dict:
    archicad.drawn_camera = dict(archicad.camera)
    return SUCCESS


def cutaway(archicad: Archicad, given: dict) -> dict:
    return {"cutawayEnabled": bool(archicad.cut_away), "cuttingPlanesVisible": False}


def _is_in_window(archicad: Archicad, guid: str) -> bool:
    element = archicad.elements.get(guid)
    if element is None or element.hidden:
        return False
    if archicad.window == "FloorPlan":
        return element.story == archicad.active_story
    return element.kind not in NOT_IN_3D and guid not in archicad.cut_away


def filter_elements(archicad: Archicad, given: dict) -> dict:
    """Knows what is hidden, and not what the sections of the 3D window cut away."""
    solid = "IsVisibleIn3D" in given.get("filters", ())
    known = [one for guid in given_guids(given["elements"]) if (one := archicad.elements.get(guid))]
    seen = [one.guid for one in known if not one.hidden and not (solid and one.kind in NOT_IN_3D)]
    return {"elements": element_ids(seen)}


def current_window(archicad: Archicad, given: dict) -> dict:
    return {"currentWindowType": archicad.window, "databaseId": {"guid": WINDOWS.get(archicad.window, FLOOR_PLAN)}}


def change_window(archicad: Archicad, given: dict) -> dict:
    window, story = given.get("windowType"), given.get("storyIndex")
    if archicad.keeps_its_window or window not in WINDOWS or window in archicad.refused_windows:
        return _failure("Failed to change the window!")
    if window == "3DModel" and "databaseId" in given:
        return _failure("Failed to change current database.")
    if given.get("databaseId", {"guid": WINDOWS[window]})["guid"].upper() != WINDOWS[window]:
        return _failure("databaseId does not belong to the requested windowType.")
    if story is not None and (window != "FloorPlan" or story not in [one.index for one in STORIES]):
        return _failure("storyIndex is out of range; see GetStories for the valid story indices.")
    archicad.window = window
    if story not in (None, archicad.active_story):
        archicad.active_story, archicad.selection = story, ()
    return SUCCESS


def save_window(archicad: Archicad, given: dict) -> dict:
    archicad.image_files.append(given["imageFilePath"])
    if archicad.window == "MasterLayout":
        raise CommandError(MASTER_LAYOUT, BAD_DATABASE)
    if refusal := never_replaced(given["imageFilePath"], given):
        raise CommandError(refusal)
    if archicad.demo_mode:
        raise CommandError(NOT_SAVED, REFUSED_COMMAND)
    Path(given["imageFilePath"]).write_bytes(facade_png(*WINDOW_SIZE))
    return {"imageFilePath": given["imageFilePath"]}


def view_image(archicad: Archicad, given: dict) -> dict:
    return {"image": facade_base64(*WINDOW_SIZE), "width": WINDOW_SIZE[0], "height": WINDOW_SIZE[1]}


def element_preview(archicad: Archicad, given: dict) -> dict:
    archicad.element(given["elementId"]["guid"])
    return {"previewImage": facade_base64(given.get("width", 128), given.get("height", 128))}


def translators(archicad: Archicad, given: dict) -> dict:
    return {"translators": [{"name": name, "preview": at == 0} for at, name in enumerate(TRANSLATORS)]}


def ifc_file(archicad: Archicad, given: dict) -> dict:
    if given["method"] == "open":
        return _failure("The simulator only saves and merges IFC files.")
    if given["method"] == "merge":
        files_of(archicad).read.append(given["ifcFilePath"])
        return SUCCESS
    if "translatorName" not in given:
        raise ConnectionError("Archicad closes while it exports without a translator.")
    if given["translatorName"] not in TRANSLATORS:
        return _failure("There is no IFC export translator with this name.")
    if archicad.demo_mode:
        return _failure("Failed to save the project as IFC", REFUSED_COMMAND)
    whole = given.get("elementsToExport") == "EntireProject" or not archicad.selection
    chosen = archicad.elements if whole else _with_hosts(archicad, archicad.selection)
    if refusal := never_replaced(given["ifcFilePath"], given):
        return _failure(refusal)
    path = Path(given["ifcFilePath"])
    path.write_text(building_ifc(re.split(r"[\\/]", given["ifcFilePath"])[-1], chosen), encoding="ascii")
    return SUCCESS


def _with_hosts(archicad: Archicad, guids: Iterable[str]) -> dict[str, Element]:
    chosen = [archicad.elements[guid] for guid in guids]
    hosts = [
        archicad.elements[one.details["ownerElementId"]["guid"]] for one in chosen if "ownerElementId" in one.details
    ]
    return {one.guid: one for one in (*hosts, *chosen)}


def capture_state(archicad: Archicad, given: dict) -> dict:
    guid = str(uuid4()).upper()
    archicad.captured[guid] = {one.guid: one.stamp for one in archicad.elements.values()}
    return {"stateId": {"guid": guid}, "type": given.get("type", "ModificationStamp")}


def release_state(archicad: Archicad, given: dict) -> dict:
    if archicad.captured.pop(given["stateId"]["guid"].upper(), None) is None:
        return _failure("The state is unknown.")
    return SUCCESS


def changes_since(archicad: Archicad, given: dict) -> dict:
    then = archicad.captured.get(given["stateId"]["guid"].upper())
    if then is None:
        raise CommandError("The state is unknown.")
    now = {one.guid: one.stamp for one in archicad.elements.values()}
    now |= {guid: NEVER_CAPTURED for guid in archicad.restless & now.keys()}
    if "toStateId" in given:
        now = archicad.captured[given["toStateId"]["guid"].upper()]
    return {
        "newElements": element_ids(now.keys() - then.keys()),
        "modifiedElements": element_ids(guid for guid in now.keys() & then.keys() if now[guid] != then[guid]),
        "deletedElements": element_ids(then.keys() - now.keys()),
    }

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.building import STORIES
from cad_simulator.reading import stories

SUCCESS = {"success": True}
NOTES = ("client", "projectName", "company", "street", "city", "country", "postalCode", "architect", "draftsmen")
MORE_NOTES = ("projectStatus", "dateOfIssue", "keywords", "notes")
LAYOUT_IDS = ("layoutDatabaseId", "layoutNavigatorItemId")
VIEW = {
    "modelViewOptions": "Einreichplan",
    "layerCombination": "Grundrisse",
    "dimensionStyle": "M",
    "drawingScale": 100,
}


def modify_story(archicad: Archicad, given: dict) -> dict:
    index = given["storyIndex"]
    if index not in [one.index for one in STORIES]:
        raise CommandError("The story does not exist.")
    told = {name: value for name, value in given.items() if name != "storyIndex"}
    archicad.story_changes[index] = archicad.story_changes.get(index, {}) | told
    return {"story": next(one for one in stories(archicad, {})["stories"] if one["index"] == index)}


def project_notes(archicad: Archicad, given: dict) -> dict:
    return dict.fromkeys((*NOTES, *MORE_NOTES), "") | archicad.project_notes


def set_project_notes(archicad: Archicad, given: dict) -> dict:
    archicad.project_notes |= given
    return SUCCESS


def view_settings(archicad: Archicad, given: dict) -> dict:
    guids = [one["navigatorItemId"]["guid"].upper() for one in given["navigatorItemIds"]]
    return {"viewSettings": [VIEW | archicad.view_settings.get(guid, {}) for guid in guids]}


def set_view_settings(archicad: Archicad, given: dict) -> dict:
    items = given["navigatorItemIdsWithViewSettings"]
    for one in items:
        guid = one["navigatorItemId"]["guid"].upper()
        archicad.view_settings[guid] = archicad.view_settings.get(guid, {}) | one["viewSettings"]
    return {"executionResults": [SUCCESS for _ in items]}


def set_layout_settings(archicad: Archicad, given: dict) -> dict:
    results = []
    for one in given["layoutsData"]:
        guid = (one.get("layoutDatabaseId") or one["layoutNavigatorItemId"])["guid"].upper()
        if archicad.layouts[guid].reserved_by_another:
            results.append({"success": False, **CommandError("The layout is reserved by another person.").as_item()})
            continue
        told = {name: value for name, value in one.items() if name not in LAYOUT_IDS}
        archicad.layout_changes[guid] = archicad.layout_changes.get(guid, {}) | told
        results.append(SUCCESS)
    return {"executionResults": results}

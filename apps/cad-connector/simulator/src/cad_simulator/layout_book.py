from dataclasses import replace

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.properties import named_guid

SUCCESS = {"success": True}
SHEET = {"horizontalSize": 841, "verticalSize": 594}
MARGINS = {"leftMargin": 0, "topMargin": 0, "rightMargin": 0, "bottomMargin": 0}


def item_tree(archicad: Archicad, given: dict) -> dict:
    if given["navigatorMapId"] != "LayoutBook":
        raise CommandError("The simulator only has a layout book.")
    folders: dict[str, list[dict]] = {}
    for guid, one in archicad.layouts.items():
        folders.setdefault(one.folder, []).append(_item(guid, "LayoutItem", one.name, one.number))
    children = [
        _item(named_guid(f"folder/{name}"), "SubSetItem", name, str(number), inside)
        for number, (name, inside) in enumerate(folders.items(), start=1)
    ]
    return {"navigatorItemTree": _item(named_guid("layout-book"), "BookItem", archicad.project.name, "", children)}


def _item(guid: str, kind: str, name: str, number: str, children: list[dict] | None = None) -> dict:
    item = {
        "navigatorItemId": {"guid": guid},
        "type": kind,
        "name": name,
        "autoTextedName": name,
        "prefix": "",
        "uiId": number,
        "customUiId": True,
        "customName": True,
        "isIndependent": False,
    }
    return item | ({"children": [{"navigatorItem": one} for one in children]} if children else {})


def rename_item(archicad: Archicad, given: dict) -> dict:
    guid = given["navigatorItemId"]["guid"].upper()
    layout = archicad.layouts.get(guid)
    if layout is None:
        raise CommandError("The navigator item does not exist.")
    if layout.reserved_by_another:
        return {"success": False, **CommandError("The layout is reserved by another person.").as_item()}
    layout = replace(layout, name=given.get("newName") or layout.name, number=given.get("newId") or layout.number)
    archicad.layouts = {**archicad.layouts, guid: layout}
    for index, state in archicad.layers_after_renaming.items():
        archicad.layer_states[index] |= state
    return SUCCESS


def databases_of_items(archicad: Archicad, given: dict) -> dict:
    return {"databases": [{"databaseId": one["navigatorItemId"]} for one in given["navigatorItemIds"]]}


def layout_settings(archicad: Archicad, given: dict) -> dict:
    guids = [(one.get("databaseId") or one["navigatorItemId"])["guid"].upper() for one in given["layoutDatabaseIds"]]
    return {
        "layoutSettings": [
            {
                "layoutName": one.name,
                "customLayoutNumbering": one.numbered_by_hand,
                "customLayoutNumber": one.number if one.numbered_by_hand else "",
                **SHEET,
                **MARGINS,
                **archicad.layout_changes.get(guid, {}),
            }
            for guid in guids
            for one in [archicad.layouts[guid]]
        ]
    }

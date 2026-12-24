import json
import re
import sys
from pathlib import Path

COMMANDS = (
    "ActivateLayerCombination",
    "CaptureElementState",
    "ChangeSelectionOfElements",
    "ChangeWindow",
    "CopyElements",
    "CreateAssociativeDimensions",
    "CreateComposites",
    "CreateDoors",
    "CreateHatches",
    "CreateHotlinkNodes",
    "CreateLabels",
    "CreateWalls",
    "CreateWindows",
    "CreateZones",
    "DeleteAttributes",
    "DeleteElements",
    "DeselectAll",
    "ExecuteAppCommand",
    "ExecuteCommands",
    "FilterElements",
    "Get2DBoundingBoxes",
    "Get3DBoundingBoxes",
    "Get3DCutawayStatus",
    "Get3DGeometryOfElements",
    "Get3DProjectionSettings",
    "GetAddOnVersion",
    "GetAllProperties",
    "GetAppCommands",
    "GetArchicadLocation",
    "GetAttributesByType",
    "GetBodyMaterialsOfElements",
    "GetCalculationUnits",
    "GetConnectedElements",
    "GetContainingDatabases",
    "GetCurrentViewImage",
    "GetCurrentWindowDrawingScale",
    "GetCurrentWindowType",
    "GetDatabaseIdFromNavigatorItemId",
    "GetDetailsOfElements",
    "GetDimensionData",
    "GetElementChangesSince",
    "GetElementPreviewImage",
    "GetElementTable",
    "GetElementsByCriteria",
    "GetElementsByIFCIds",
    "GetElementsByType",
    "GetFavoritesByType",
    "GetGDLParametersOfElements",
    "GetGeoLocation",
    "GetHotlinks",
    "GetIFCAttributesOfElements",
    "GetIFCExportTranslators",
    "GetIFCPropertiesOfElements",
    "GetIFCSpatialStructure",
    "GetIFCTypeOfElements",
    "GetLayoutSettings",
    "GetLibraryPartDetails",
    "GetModelSummary",
    "GetNavigatorItemTree",
    "GetOpeningDetails",
    "GetProjectInfo",
    "GetPublisherSets",
    "GetQuantitiesOfElements",
    "GetSelectedElements",
    "GetStories",
    "GetSurfaces",
    "GetSuspendGroupsMode",
    "GetTypedPropertyValuesOfElements",
    "GetView2DTransformations",
    "HighlightElements",
    "IFCFileOperation",
    "ImportFavorites",
    "ModifyAssociativeDimensions",
    "ModifyColumns",
    "ModifyDoors",
    "ModifyLabels",
    "ModifyLayers",
    "ModifySlabs",
    "ModifyWalls",
    "ModifyZones",
    "MoveElements",
    "PhotoRender",
    "PublishPublisherSet",
    "RebuildView",
    "ReleaseElementState",
    "RenameNavigatorItem",
    "RotateElements",
    "SaveCurrentWindowAsImage",
    "Set3DProjectionSettings",
    "SetClassificationsOfElements",
    "SetDetailsOfElements",
    "SetGDLParametersOfElements",
    "SetLibraryPartScripts",
    "SetProjectInfoField",
    "SetPropertyValuesOfElements",
    "SetSuspendGroupsMode",
    "SetZoom",
    "SplitElements",
    "UpdateHotlinks",
    "UpdateZones",
    "ZoomToElements",
)
SINCE = re.compile(r"Available from Archicad (\d\d)")


def read_script(path: Path) -> object:
    text = path.read_text(encoding="utf-8")
    start = min(at for at in (text.find("["), text.find("{")) if at >= 0)
    return json.loads(text[start:].rstrip().rstrip(";"))


def without_prose(node: object) -> object:
    if isinstance(node, list):
        return [without_prose(one) for one in node]
    if not isinstance(node, dict):
        return node
    return {key: without_prose(value) for key, value in node.items() if key != "description" or isinstance(value, dict)}


def named_references(node: object) -> set[str]:
    return set(re.findall(r'"#/(\w+)"', json.dumps(node)))


def reachable(nodes: list, definitions: dict) -> dict:
    found: dict = {}
    waiting = named_references(nodes)
    while waiting:
        name = waiting.pop()
        found[name] = without_prose(definitions[name])
        waiting |= named_references(found[name]) - found.keys()
    return dict(sorted(found.items()))


def main(checkout: Path) -> None:
    docs = checkout / "docs" / "archicad-addon"
    groups = read_script(docs / "command_definitions.js")
    published = {command["name"]: command for group in groups for command in group["commands"]}
    commands = {}
    for name in COMMANDS:
        since = SINCE.search(published[name]["description"])
        commands[name] = {
            "since": int(since[1]) if since else 25,
            "input": without_prose(published[name]["inputScheme"]),
            "output": without_prose(published[name]["outputScheme"]),
        }
    definitions = reachable(list(commands.values()), read_script(docs / "common_schema_definitions.js"))
    bundle = {
        "source": "https://github.com/ENZYME-APD/tapir-archicad-automation, MIT License, Copyright (c) 2024 Enzyme APD",
        "tapirVersion": "3.1.0",
        "commands": commands,
        "definitions": definitions,
    }
    target = Path(__file__).parent / "src" / "cad_simulator" / "tapir_schemas.json"
    target.write_text(json.dumps(bundle, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

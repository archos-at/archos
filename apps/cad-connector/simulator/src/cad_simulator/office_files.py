from dataclasses import dataclass, field
from pathlib import Path

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.attributes import named_guid
from cad_simulator.picture import facade_png

SUCCESS = {"success": True}
LIBRARY = "\\\\buero-server\\bibliothek\\"
STAIR_CORE, STAIR_CORE_FILE = named_guid("hotlink Stiegenhaus"), "\\\\buero-server\\module\\Stiegenhaus.mod"
PLANS, PLANS_FOLDER = "Einreichung", "\\\\buero-server\\ausgang\\Lindengasse"
RAILING = "Geländer Büro"


@dataclass
class OfficeFiles:
    hotlinks: dict[str, str] = field(default_factory=lambda: {STAIR_CORE: STAIR_CORE_FILE})
    publisher_sets: dict[str, str] = field(default_factory=lambda: {PLANS: PLANS_FOLDER})
    library_parts: dict[str, dict] = field(default_factory=lambda: {RAILING: {}})
    library: str = LIBRARY
    published: list[str] = field(default_factory=list)
    read: list[str] = field(default_factory=list)


def files_of(archicad: Archicad) -> OfficeFiles:
    if archicad.office_files is None:
        archicad.office_files = OfficeFiles()
    return archicad.office_files


def never_replaced(path: str, given: dict) -> str | None:
    if given.get("overwrite", True) or not Path(path).exists():
        return None
    return f"The file '{path}' already exists and overwrite is false: nothing was written."


def hotlinks(archicad: Archicad, given: dict) -> dict:
    nodes = files_of(archicad).hotlinks.items()
    return {"hotlinks": [{"location": place, "hotlinkNodeId": {"guid": guid}} for guid, place in nodes]}


def create_hotlinks(archicad: Archicad, given: dict) -> dict:
    office, made = files_of(archicad), []
    for one in given["hotlinkNodes"]:
        guid = named_guid(f"hotlink {one['sourceLocation']}")
        made.append({"hotlinkNodeId": {"guid": guid}, "existing": guid in office.hotlinks})
        office.hotlinks[guid] = one["sourceLocation"]
    return {"hotlinkNodes": made}


def update_hotlinks(archicad: Archicad, given: dict) -> dict:
    office, results = files_of(archicad), []
    for one in given["hotlinkNodes"]:
        office.read.append(office.hotlinks[one["hotlinkNodeId"]["guid"].upper()])
        results.append({"success": True, "hotlinkNodeId": one["hotlinkNodeId"]})
    return {"executionResults": results}


def publisher_sets(archicad: Archicad, given: dict) -> dict:
    sets = files_of(archicad).publisher_sets.items()
    return {
        "publisherSets": [
            {"name": name, "rootNavigatorItemId": {"guid": named_guid(f"set {name}")}, "path": place}
            for name, place in sets
        ]
    }


def publish(archicad: Archicad, given: dict) -> dict:
    office = files_of(archicad)
    place = office.publisher_sets[given["publisherSetName"]]
    office.published.append(place)
    return {"outputFolder": place, "writtenFiles": [f"{place}\\A-101.pdf"]}


def part_details(archicad: Archicad, given: dict) -> dict:
    return {"libraryParts": [_part(archicad, one.get("name", "")) for one in given["libraryParts"]]}


def _part(archicad: Archicad, name: str) -> dict:
    if name not in files_of(archicad).library_parts:
        return CommandError("The library part is not loaded.").as_item()
    return {"name": name, "path": f"{files_of(archicad).library}{name}.gsm", "index": 1}


def set_scripts(archicad: Archicad, given: dict) -> dict:
    parts = files_of(archicad).library_parts
    for one in given["libraryParts"]:
        parts[one["name"]] = parts[one["name"]] | one["scripts"]
    return {"executionResults": [SUCCESS for _ in given["libraryParts"]]}


def import_favorites(archicad: Archicad, given: dict) -> dict:
    files_of(archicad).read.append(given["path"])
    return {"success": True, "addedFavoriteNames": [Path(given["path"]).stem]}


def photo_render(archicad: Archicad, given: dict) -> dict:
    if refusal := never_replaced(given["imageFilePath"], given):
        return {"success": False, **CommandError(refusal).as_item()}
    Path(given["imageFilePath"]).write_bytes(facade_png(64, 48))
    return SUCCESS

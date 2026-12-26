from __future__ import annotations

from pathlib import Path

from ifc_spatial.model import SpatialModel
from ifc_spatial.tools_measure import survey
from ifc_writer import Writer
from ifc_writer import gid


def _open_kitchen(path: Path) -> SpatialModel:
    """A kitchen and a living room with no wall between them, and one window that runs across both."""
    w = Writer("Offene Kueche")
    building = w.product("IfcBuilding", "Building", "Haus", CompositionType="ELEMENT")
    storey = w.product("IfcBuildingStorey", "Storey", "Erdgeschoss", CompositionType="ELEMENT", Elevation=0.0)
    w.rel("IfcRelAggregates", "Aggr1", RelatingObject=w.project, RelatedObjects=[building])
    w.rel("IfcRelAggregates", "Aggr2", RelatingObject=building, RelatedObjects=[storey])

    kitchen = w.product("IfcSpace", "Kitchen", "Kueche", (0.0, 3.0, 0.2, 4.2, 0.0, 2.8))
    living = w.product("IfcSpace", "Living", "Wohnen", (3.0, 8.0, 0.2, 4.2, 0.0, 2.8))
    w.rel("IfcRelAggregates", "Aggr3", RelatingObject=storey, RelatedObjects=[kitchen, living])

    wall = w.product("IfcWall", "South", "Fassade", (0.0, 8.0, 0.0, 0.2, 0.0, 3.0))
    void = w.product("IfcOpeningElement", "Void", "Void", (2.0, 4.0, 0.0, 0.2, 0.9, 2.2))
    window = w.product("IfcWindow", "Window", "Fensterband", (2.0, 4.0, 0.0, 0.2, 0.9, 2.2))
    w.rel("IfcRelVoidsElement", "Voids", RelatingBuildingElement=wall, RelatedOpeningElement=void)
    w.rel("IfcRelFillsElement", "Fills", RelatingOpeningElement=void, RelatedBuildingElement=window)
    w.pset("External", "Pset_WindowCommon", [("IsExternal", "IfcBoolean", True)], [window])
    w.rel("IfcRelContainedInSpatialStructure", "Contains", RelatingStructure=storey, RelatedElements=[wall, window])

    area = w.file.create_entity("IfcQuantityArea", Name="NetFloorArea", AreaValue=26.12)
    quantities = w.file.create_entity(
        "IfcElementQuantity", GlobalId=gid("Qto"), Name="Qto_SpaceBaseQuantities", Quantities=[area]
    )
    w.rel("IfcRelDefinesByProperties", "Declares", RelatingPropertyDefinition=quantities, RelatedObjects=[living])
    return w.write(path / "kitchen.ifc")


def _survey(path: Path) -> dict:
    model = _open_kitchen(path)
    return survey(lambda _: model, {"measure": "lightEntryArea", "kind": "space"})


def test_a_window_counted_for_two_rooms_is_said_to_be(tmp_path: Path) -> None:
    (shared,) = _survey(tmp_path)["summary"]["sharedOpenings"]

    assert shared["name"] == "Fensterband"
    assert {room["name"] for room in shared["rooms"]} == {"Kueche", "Wohnen"}


def test_the_floor_area_the_file_contradicts_is_carried_on_its_row(tmp_path: Path) -> None:
    out = _survey(tmp_path)

    rows = {row["name"]: row["answer"] for row in out["results"]}
    assert rows["Wohnen"]["value"]["floorAreaDeclared"] == 26.12
    assert rows["Wohnen"]["value"]["floorArea"] == 20.0
    assert "floorAreaDeclared" not in rows["Kueche"]["value"]
    assert [row["name"] for row in out["summary"]["disagree"]] == ["Wohnen"]


def test_a_caveat_every_row_holds_is_said_once(tmp_path: Path) -> None:
    out = _survey(tmp_path)

    assert out["summary"]["caveat"].startswith("Gemessen ist die ROHBAULICHTE")
    assert not any("ROHBAULICHTE" in row["answer"].get("caveat", "") for row in out["results"])

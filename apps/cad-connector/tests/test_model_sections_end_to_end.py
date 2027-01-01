from collections import Counter

import pytest

from cad_simulator.attributes import WOOL, attribute_guid
from cad_simulator.sections import draw_floor_joint
from cad_simulator.windows import shown_in
from change_requests import change

pytestmark = pytest.mark.e2e
COMPOSITE_NAME = "Construction_CompositeName"
UPRIGHT = {
    "basePoint": {"x": 5.0, "y": -1.18, "z": 0.0},
    "axisX": {"x": 0.0, "y": 1.0, "z": 0.0},
    "axisY": {"x": 0.0, "y": 0.0, "z": 1.0},
    "axisZ": {"x": 1.0, "y": 0.0, "z": 0.0},
}


@pytest.fixture
def floor_joint(shared_office):
    archicad = shared_office.archicad
    before = (
        archicad.elements,
        archicad.windows,
        archicad.axes,
        list(archicad.undo_steps),
        dict(archicad.made_composites),
    )
    window, _ = draw_floor_joint(archicad)
    yield shared_office, window
    archicad.elements, archicad.windows, archicad.axes, archicad.undo_steps, archicad.made_composites = before


def called(office, name: str, **params) -> dict:
    return office.workspace.result("call", {"name": name, "params": params})["answer"]


def outer_wall(office) -> str:
    return next(guid for guid, one in office.archicad.elements.items() if one.element_id == "W-41")


def cut(office, guid: str) -> list[dict]:
    asked = {"elements": [{"elementId": {"guid": guid}}], "cutPlane": UPRIGHT}
    [only] = called(office, "elements_get_cut_polygons_of_elements", **asked)["cutPolygons"]
    return only["bodies"]


def width(body: dict) -> float:
    across = [one["x"] for one in body["polygons"][0]["polygonOutline"]]
    return round(max(across) - min(across), 6)


def test_a_detail_leads_to_the_section_it_was_cut_from(floor_joint):
    office, _ = floor_joint
    [section] = called(office, "navigator_get_databases", types=["Section"])["databases"]
    inside = [{"databaseId": section["databaseId"]}]
    [marker] = called(office, "elements_get_elements_by_criteria", types=["Detail"], databases=inside)["elements"]
    [host] = called(office, "app_get_containing_databases", elements=[marker])["databases"]
    assert host["databaseId"] == section["databaseId"]
    seen = {
        one["elementId"]["guid"] for one in called(office, "elements_get_all_elements", databases=inside)["elements"]
    }
    assert outer_wall(office) in seen


def test_the_section_cuts_a_wall_into_its_layers(floor_joint):
    office, _ = floor_joint
    bodies = cut(office, outer_wall(office))
    if office.archicad.version < 28:
        assert [width(one) for one in bodies] == [0.43]
        assert "buildingMaterialName" not in bodies[0]
        return
    assert [(one["buildingMaterialName"], width(one)) for one in bodies] == [
        ("Mineralwolle", 0.18),
        ("Hochlochziegel", 0.25),
    ]


def test_a_detail_counts_from_the_middle_of_its_marker_and_the_section_from_the_origin(floor_joint):
    office, window = floor_joint
    archicad = office.archicad
    [marker] = [one for one in archicad.elements.values() if one.kind == "Detail"]
    across = [one["x"] for one in marker.details["clipPolygon"]]
    middle = (min(across) + max(across)) / 2
    drawn = [one["x"] for one in shown_in(archicad, window)[0].details["coordinates"]]
    bodies = cut(office, outer_wall(office))
    brick = [one["x"] + UPRIGHT["basePoint"]["y"] for one in bodies[-1]["polygons"][0]["polygonOutline"]]
    assert round(max(drawn) + middle, 6) == round(max(brick), 6)


def test_a_wall_with_doors_and_windows_is_a_closed_solid(floor_joint):
    office, _ = floor_joint
    walls = [one.guid for one in office.archicad.elements.values() if one.kind == "Wall"]
    asked = [{"elementId": {"guid": guid}} for guid in walls]
    for one in called(office, "elements_get3_d_geometry_of_elements", elements=asked)["geometries3D"]:
        [body] = one["bodies"]
        rings = [ring["vertexIds"] for face in body["polygons"] for ring in (face, *face.get("holes", []))]
        edges = Counter(edge for ring in rings for edge in zip(ring, [*ring[1:], ring[0]], strict=True))
        assert all(times == 1 and edges[(end, begin)] == 1 for (begin, end), times in edges.items())


def test_a_corrected_build_up_comes_as_a_new_composite_and_the_wall_moves_onto_it(floor_joint):
    office, _ = floor_joint
    guid, line = outer_wall(office), {"lineTypeId": {"attributeId": {"guid": attribute_guid("Line", 1)}}, "linePen": 1}
    asked = {"attributeIds": [{"attributeId": {"guid": attribute_guid("Composite", 1)}}]}
    [found] = called(office, "attributes_get_composite_attributes", **asked)["attributes"]
    skins = [one["compositeSkin"] for one in found["compositeAttribute"]["compositeSkins"]]
    wool = attribute_guid("BuildingMaterial", WOOL)
    thicker = {
        "name": "AW 25 HLZ + 20 WDVS",
        "useWith": ["Wall"],
        "skins": [
            {
                "type": "Core" if one["isCore"] else "Other",
                "buildingMaterialId": one["buildingMaterialId"],
                "framePen": 1,
                "thickness": 0.2
                if one["buildingMaterialId"]["attributeId"]["guid"].upper() == wool
                else one["thickness"],
            }
            for one in skins
        ],
        "separators": [line] * 3,
    }
    wanted = change(
        {"guid": guid, "property": COMPOSITE_NAME, "value": thicker["name"]},
        steps=[
            {"command": "attributes_create_composites", "params": {"compositeDataArray": [thicker]}, "note": "Dämmt."}
        ],
    )
    basis = office.workspace.result("rehearse", wanted)["basis"]
    assert office.workspace.result("apply", {**wanted, "basis": basis})["unverified"] == 0
    assert round(sum(width(one) for one in cut(office, guid)), 6) == 0.45

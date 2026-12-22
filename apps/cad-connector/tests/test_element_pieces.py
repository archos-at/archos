import copy
import random

from cad_connector.element_pieces import UNITS_PER_METRE, content_hash, office_properties, piece_of
from cad_connector.property_catalogue import Property
from cad_connector.wire import ElementRow

WALL = "4F53768D-3A99-44E4-ADEC-3E51FB371581"
PAINT, PLASTER = "A8563212-8992-8E41-9157-7EE527D315A4", "0507DBA4-9801-442A-95B6-EE021AF04D56"
CORNERS = [(x, y, z) for z in (0.0, 2.8) for y in (0.0, 0.25) for x in (0.0, 4.0333333)]
FACES = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
FIRE = Property("Brandschutz/REI", "1", "singleEnum", True, "", group="Brandschutz", name="REI", custom=True)
U_VALUE = Property("Bauphysik/U", "2", "number", True, "Bauphysik/U", group="Bauphysik", name="U", custom=True)
NUMBER = Property("Door_Number", "3", "string", True, "Tür/Nummer", group="Tür", name="Nummer")
LAYER = Property("ModelView_LayerName", "4", "string", True, "Modellansicht/Ebene", group="Modellansicht", name="Ebene")


def wall(**values) -> ElementRow:
    return ElementRow(guid=WALL, type="Wall", element_id="AW_01", story=1, values=values)


def body(corners=CORNERS, faces=FACES) -> dict:
    vertices = [dict(zip("xyz", one, strict=True)) for one in corners]
    painted = [
        {"surfaceId": {"guid": PAINT if at else PLASTER}, "vertexIds": list(one)} for at, one in enumerate(faces)
    ]
    return {"bodies": [{"vertices": vertices, "polygons": painted}]}


def facts(**changed) -> dict:
    exported = {"source": "preview", "valueType": "IfcLabel", "propertySetName": "Pset_WallCommon"}
    given = {
        "type": {"ifcType": "IfcWall"},
        "attributes": {"ifcAttributes": [{"name": "Name", "value": "AW_01"}, {"name": "Description"}]},
        "properties": {
            "ifcProperties": [
                {**exported, "name": "Status", "value": "NEW", "propertyType": "EnumeratedValue"},
                {**exported, "name": "FireRating", "value": "", "propertyType": "SingleValue"},
                {**exported, "name": "Status", "value": "NEW", "source": "entered", "propertyType": "SingleValue"},
            ]
        },
        "quantities": {"quantities": {"volume": 2.8233333}},
        "materials": {"bodies": [{"buildingMaterialName": "Beton"}, {"buildingMaterialName": "Beton"}]},
        "geometry": body(),
        "details": {},
    }
    return given | changed


def test_the_same_wall_read_again_has_the_same_hash_though_the_kernel_numbers_it_anew():
    first = content_hash(piece_of(wall(), facts()))
    for seed in range(20):
        shuffle = random.Random(seed)
        order = shuffle.sample(range(len(CORNERS)), len(CORNERS))
        corners = [tuple(value + shuffle.uniform(-1e-9, 1e-9) for value in CORNERS[at]) for at in order]
        faces = [[order.index(at) for at in one[turn:] + one[:turn]] for one in FACES for turn in [seed % 4]]
        again = body(corners, faces)
        shuffle.shuffle(again["bodies"][0]["polygons"])
        assert content_hash(piece_of(wall(), facts(geometry=again))) == first


def test_a_wall_moved_by_a_millimetre_is_another_piece():
    moved = body([(x + 0.001, y, z) for x, y, z in CORNERS])
    assert content_hash(piece_of(wall(), facts(geometry=moved))) != content_hash(piece_of(wall(), facts()))


def test_a_length_on_a_whole_millimetre_does_not_sit_on_the_edge_between_two_values():
    moved = [body([(x + off, y, z) for x, y, z in CORNERS]) for off in (0, 1e-7)]
    exact, noisy = (piece_of(wall(), facts(geometry=one)) for one in moved)
    assert exact == noisy
    assert max(exact["bodies"][0]["points"]) == round(4.0333333 * UNITS_PER_METRE)


def test_an_empty_value_and_one_no_export_would_write_are_left_out():
    assert piece_of(wall(), facts())["properties"] == [
        {"set": "Pset_WallCommon", "name": "Status", "valueType": "IfcLabel", "value": "NEW", "enumerated": True}
    ]


def test_what_the_office_defined_is_carried_under_its_own_group_with_the_layer():
    offered = office_properties([FIRE, U_VALUE, NUMBER, LAYER])
    assert offered == [FIRE, U_VALUE, LAYER]
    row = wall(**{FIRE.key: "REI 90", U_VALUE.key: 0.18000000000000002, LAYER.key: "110 Wand"})
    found = {(one["set"], one["name"]): one for one in piece_of(row, facts(), offered)["properties"]}
    assert found["Brandschutz", "REI"]["value"] == "REI 90"
    assert (found["Bauphysik", "U"]["valueType"], found["Bauphysik", "U"]["value"]) == ("IfcReal", "0.18")
    assert found["Modellansicht", "Ebene"]["value"] == "110 Wand"


def test_a_property_without_a_value_does_not_say_there_is_none():
    row = wall(**{FIRE.key: None, U_VALUE.key: 0.0})
    named = [one["name"] for one in piece_of(row, facts(), [FIRE, U_VALUE])["properties"]]
    assert named == ["U", "Status"]


def test_a_reading_leaves_its_facts_as_they_were():
    given = facts()
    before = copy.deepcopy(given)
    piece_of(wall(), given)
    assert given == before

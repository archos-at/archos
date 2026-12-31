import random

from cad_connector.element_pieces import content_hash, piece_of
from cad_connector.wire import ElementRow

WALL = "4F53768D-3A99-44E4-ADEC-3E51FB371581"
PAINT, PLASTER = "A8563212-8992-8E41-9157-7EE527D315A4", "0507DBA4-9801-442A-95B6-EE021AF04D56"
CORNERS = [(x, y, z) for z in (0.0, 2.8) for y in (0.0, 0.25) for x in (0.0, 4.0333333)]
FACES = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]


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


def test_a_piece_says_whether_its_classifications_were_read():
    places = [{"system": one, "edition": "", "code": "1", "name": ""} for one in ("B", "A")]
    assert "classifications" not in piece_of(wall(), facts())
    assert piece_of(wall(), facts(), (), [])["classifications"] == []
    assert content_hash(piece_of(wall(), facts(), (), places)) == content_hash(
        piece_of(wall(), facts(), (), places[::-1])
    )


def test_a_wall_moved_by_a_millimetre_is_another_piece():
    moved = body([(x + 0.001, y, z) for x, y, z in CORNERS])
    assert content_hash(piece_of(wall(), facts(geometry=moved))) != content_hash(piece_of(wall(), facts()))

from cad_connector.element_details import leaves_of
from cad_connector.element_drafts import ElementDraft

GUID = "A1B2C3D4-0000-4000-8000-000000000009"
CORNERS = [{"x": 0.0, "y": 0.0}, {"x": 4.0, "y": 0.0}, {"x": 4.0, "y": 2.0}, {"x": 0.0, "y": 2.0}]


def detail(kind: str, **details) -> dict:
    return {"type": kind, "id": "X-1", "floorIndex": 0, "layerIndex": 1, "details": details}


def slab(**more) -> dict:
    fields = {"thickness": 0.3, "level": 0.0, "zCoordinate": 3.0, "polygonOutline": CORNERS}
    return detail("Slab", **{**fields, **more})


def wall(**more) -> dict:
    ends = {"begCoordinate": {"x": 0.0, "y": 0.0}, "endCoordinate": {"x": 4.0, "y": 0.0}}
    return detail("Wall", **{**ends, "zCoordinate": 0.0, "bottomOffset": 0.0, "flipped": False, **more})


def drafted(one: dict) -> ElementDraft:
    return ElementDraft.of(GUID, one)


def told(draft: ElementDraft) -> list[tuple]:
    return [(one.path, one.before, one.after) for one in draft.changes()]


def test_a_slab_that_also_got_thicker_is_a_surprise():
    draft = drafted(slab())
    draft.move((1.0, 0.0, 0.0))
    moved = [{"x": one["x"] + 1, "y": one["y"]} for one in CORNERS]
    now = leaves_of(slab(polygonOutline=moved, thickness=0.35))
    assert [(one.path, one.before, one.after) for one in draft.surprises(now)] == [("thickness", 0.3, 0.35)]


def test_a_move_that_did_not_happen_is_seen():
    draft = drafted(wall())
    draft.move((1.0, 0.0, 0.0))
    assert not draft.took("position.x", leaves_of(wall()))


def test_a_field_archicad_does_not_show_is_neither_known_before_nor_verified():
    draft = drafted(detail("Morph"))
    draft.set({"elementId": {"guid": GUID}, "translation": {"x": 1.0, "y": 0.0}}, "modify")
    assert told(draft)[0] == ("translation.x", None, 1.0)
    assert not draft.took("translation.x", leaves_of(detail("Morph")))

from collections import Counter
from dataclasses import replace

import pytest

from cad_connector import calls
from cad_connector.story_plans import zone_name_or_number
from cad_simulator import batch, commands, writing
from cad_simulator.archicad import CommandError
from cad_simulator.attributes import COMPOSITES, attribute_guid
from cad_simulator.building import FIRST_DOOR, STORIES
from cad_simulator.commands import OFFICIAL, TAPIR
from change_requests import FIRE, change, moving, setting

pytestmark = pytest.mark.e2e
COMPOSITE, NUMBER = "Construction_CompositeName", "Türen/Türnummer"
AW25, AW38 = COMPOSITES[1], COMPOSITES[2]
STAIR = "C0000000-0000-4000-8000-000000000003"


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps


def of_kind(office, kind: str, story: int = 0) -> list:
    return [one for one in office.archicad.elements.values() if (one.kind, one.story) == (kind, story)]


def outer_walls(office, story: int = 0) -> list:
    return [one for one in of_kind(office, "Wall", story) if one.details["begThickness"] > 0.2]


def shapes(answer: dict, role: str) -> dict:
    return {one["guid"]: one for one in answer["plan"]["shapes"] if one["role"] == role}


def rebuilt(*walls, name: str = AW38) -> dict:
    return change(*(setting(name, COMPOSITE, one.guid) for one in walls))


def applied(office, wanted: dict) -> dict:
    return office.workspace.result("apply", {**wanted, "basis": office.workspace.result("rehearse", wanted)["basis"]})


def office_shape(office, element) -> dict:
    shown = office.workspace.result("show", {"groups": [{"guids": [element.guid]}]})
    return next(one for one in shown["plan"]["shapes"] if one["guid"] == element.guid)


def room_at(office, y: float, story: int):
    zone = of_kind(office, "Zone", story)[0]
    corners = [{"x": x, "y": at} for x, at in ((0.5, y), (5.0, y), (5.0, 4.0), (0.5, 4.0))]
    office.archicad.put(zone.with_details(isManual=False, boundaryMethod="InnerEdge", polygonOutline=corners))
    return zone


def broken(archicad, given):
    raise CommandError("Not now.")


def test_a_preview_draws_its_elements_among_the_rest_of_their_story(open_office):
    walls = outer_walls(open_office)
    found = open_office.workspace.result("rehearse", rebuilt(*walls))
    story = next(one for one in STORIES if one.index == 0)
    assert (found["plan"]["story"], found["plan"]["storyName"], found["elements"]) == (0, story.name, 4)
    assert shapes(found, "changed").keys() == {one.guid for one in walls}
    around = {one["type"] for one in shapes(found, "context").values()}
    assert around == {"Wall", "Door", "Window", "Zone", "Slab"}
    first = shapes(found, "changed")[walls[0].guid]
    assert (first["points"], first["closed"]) == ([[0.0, 0.0], [12.0, 0.0], [12.0, 0.38], [0.0, 0.38]], True)
    assert [one["role"] for one in found["plan"]["shapes"]][-4:] == ["changed"] * 4


def test_a_preview_tells_how_high_its_elements_stand_and_what_carries_them(open_office):
    wall = outer_walls(open_office, 1)[0]
    plan = open_office.workspace.result("rehearse", rebuilt(wall))["plan"]
    drawn = {one["guid"]: one for one in plan["shapes"]}
    assert (drawn[wall.guid]["base"], drawn[wall.guid]["height"]) == (0, wall.details["height"])
    assert all("height" in one for one in plan["shapes"] if one["type"] != "Zone")
    (below,) = plan["below"]
    assert below["base"] == -3
    assert len(below["outlines"][0]) == 4


def test_a_stair_that_goes_is_drawn_by_the_box_it_fills(open_office):
    turning = [{"x": x, "y": y} for x, y in ((1.0, 1.0), (4.0, 1.0), (4.0, 3.0))]
    sizes = {"riserHeight": 0.18, "flightWidth": 1.2, "totalHeight": 3.0, "topOffset": 0.0, "level": 0.0}
    told = {"treadDepthLocked": True, "totalHeightLocked": True, "finishVisible": True, "rules": {}, "zCoordinate": 0.0}
    details = {"stepNum": 17, **sizes, **told, "baseLinePoints": turning}
    open_office.archicad.put(replace(of_kind(open_office, "Slab")[0], guid=STAIR, kind="Stair", details=details))
    gone = {"command": "elements_delete_elements", "params": {"elements": [{"elementId": {"guid": STAIR}}]}}
    drawn = shapes(open_office.workspace.result("rehearse", change(steps=(gone,))), "changed")[STAIR]
    assert (drawn["type"], drawn["closed"], drawn["base"], drawn["height"]) == ("Stair", True, 0, 2.5)
    assert drawn["points"] == [[1.0, 1.0], [4.0, 1.0], [4.0, 3.0], [1.0, 3.0]]


def test_the_rooms_of_the_plan_are_called_as_in_the_model(open_office):
    drawn = shapes(open_office.workspace.result("rehearse", rebuilt(outer_walls(open_office)[0])), "context")
    names = {guid: one.get("name") for guid, one in drawn.items() if one["type"] == "Zone"}
    assert names == {one.guid: one.details["name"] for one in of_kind(open_office, "Zone")}
    assert not any("name" in one for one in drawn.values() if one["type"] != "Zone")


def test_a_room_without_a_name_goes_by_its_number():
    assert zone_name_or_number({"type": "Zone", "details": {"name": " ", "numberStr": "2.09"}}) == "2.09"
    assert zone_name_or_number({"type": "Zone", "details": {}}) is None


@pytest.mark.parametrize("story", [0, 1])
def test_a_wall_unlike_the_others_is_named_on_whichever_story_it_stands(open_office, story):
    walls = outer_walls(open_office)
    thin = next(one for one in of_kind(open_office, "Wall", story) if one.details["begThickness"] < 0.2)
    found = open_office.workspace.result("rehearse", rebuilt(*walls, thin))
    assert found["unlike"] == [thin.guid]
    assert (thin.guid in shapes(found, "changed")) == (story == 0)


def test_the_walls_unlike_the_others_are_named_without_a_plan_too(open_office, monkeypatch):
    monkeypatch.setitem(TAPIR, "GetElementTable", broken)
    thin = next(one for one in of_kind(open_office, "Wall", -1) if one.details["begThickness"] < 0.2)
    found = open_office.workspace.result("rehearse", rebuilt(*outer_walls(open_office, -1), thin))
    assert "plan" not in found
    assert found["unlike"] == [thin.guid]


def test_a_wall_that_gets_another_property_is_not_unlike_for_that(open_office):
    first, *others = outer_walls(open_office)
    wanted = change(setting("EI 90", FIRE, first.guid), *(setting(AW38, COMPOSITE, one.guid) for one in others))
    assert open_office.workspace.result("rehearse", wanted)["unlike"] == []


def test_what_is_new_is_drawn_without_a_guid_and_a_copy_where_it_goes(open_office):
    wall = outer_walls(open_office)[0]
    window = {"ownerWallId": {"guid": wall.guid}, "centerOffset": 5.0, "width": 1.0}
    copying = moving(wall.guid, 20)
    copying["params"]["elementsWithMoveVectors"][0]["copy"] = True
    steps = ({"command": "elements_create_windows", "params": {"windowsData": [window]}}, copying)
    found = open_office.workspace.result("rehearse", change(steps=steps))
    drawn = {one["type"]: one["points"][0] for one in found["plan"]["shapes"] if one["guid"] is None}
    assert drawn == {"Window": [4.5, 0.0], "Wall": [20.0, 0.0]}


def test_what_moves_is_drawn_where_it_goes_and_where_it_stood(open_office):
    wall, other = outer_walls(open_office)[:2]
    steps = (moving(wall.guid, 0.3),)
    found = open_office.workspace.result("rehearse", change(setting(guid=other.guid), steps=steps))
    drawn = {one["role"]: one for one in found["plan"]["shapes"] if one.get("leftBy", one["guid"]) == wall.guid}
    assert (drawn["left"]["points"][0], drawn["left"]["guid"]) == ([0.0, 0.0], None)
    assert (drawn["changed"]["points"][0], drawn["changed"]["height"]) == ([0.3, 0.0], drawn["left"]["height"])
    assert [one["leftBy"] for one in found["plan"]["shapes"] if one["role"] == "left"] == [wall.guid]


def test_the_doors_and_windows_of_a_wall_that_moves_go_along(open_office):
    openings = [*of_kind(open_office, "Door"), *of_kind(open_office, "Window")]
    door = next(one for one in openings if one.guid == FIRST_DOOR)
    wall = open_office.archicad.elements[door.details["ownerElementId"]["guid"]]
    found = open_office.workspace.result("rehearse", change(steps=(moving(wall.guid, 0.3),)))["carried"]
    own = [one for one in openings if one.details["ownerElementId"]["guid"] == wall.guid]
    assert {one["type"]: one["count"] for one in found} == Counter(one.kind for one in own)
    assert "carried" not in open_office.workspace.result("rehearse", rebuilt(wall))


def test_a_preview_calls_its_fields_as_archicad_does_and_tells_what_they_measure(open_office):
    opens, state = "Türen/Öffnungswinkel", "Category_RenovationStatus"
    found = open_office.workspace.result("rehearse", change(setting(45, opens), setting("Bestand", state)))
    assert found["fields"] == {
        opens: {"name": opens, "measure": "angle"},
        state: {"name": "Umbaustatus", "measure": None},
        "Category_Position": {"name": "Position", "measure": None},
    }


def test_a_new_wall_is_drawn_as_thick_as_its_build_and_up_to_the_story_it_is_linked_to(open_office):
    given = {
        "floorIndex": 1,
        "begCoordinate": {"x": 1.0, "y": 2.0},
        "endCoordinate": {"x": 5.0, "y": 2.0},
        "compositeId": {"guid": attribute_guid("Composite", 2)},
        "relativeTopStory": 1,
    }
    steps = ({"command": "elements_create_walls", "params": {"wallsData": [given]}},)
    found = open_office.workspace.result("rehearse", change(steps=steps))
    (new,) = [one for one in found["plan"]["shapes"] if one["guid"] is None]
    assert (new["closed"], new["base"], new["height"]) == (True, 0.0, 3.0)
    across = {y for _, y in new["points"]}
    assert max(across) - min(across) == pytest.approx(0.52)


def test_what_a_label_is_put_to_and_the_line_of_a_dimension_show_where_something_new_comes(open_office):
    window = of_kind(open_office, "Window")[0]
    label = {"labelClass": "Text", "text": "120 × 140", "floorInd": 0, "parentElementId": {"guid": window.guid}}
    spots = [{"x": 1.0, "y": 2.0}, {"x": 4.0, "y": 2.0}]
    line = {
        "floorIndex": 0,
        "direction": {"x": 1, "y": 0},
        "referencePoint": spots[0],
        "witnessPoints": [{"coordinate": one} for one in spots],
    }
    steps = [
        {"command": "elements_create_labels", "params": {"labelsData": [label]}, "note": "Labels one window."},
        {
            "command": "elements_create_associative_dimensions",
            "params": {"dimensionsData": [line]},
            "note": "Measures the corridor.",
        },
    ]
    found = open_office.workspace.result("rehearse", change(steps=steps))
    new = {one["type"]: one for one in found["plan"]["shapes"] if one["guid"] is None}
    there = office_shape(open_office, window)
    assert (new["Window"]["points"], new["Window"]["height"]) == (there["points"], there["height"])
    assert (new["Dimension"]["points"], new["Dimension"]["closed"]) == ([[1.0, 2.0], [4.0, 2.0]], False)


def test_something_new_without_a_place_on_the_plan_comes_without_a_plan(open_office):
    label = {"labelClass": "Text", "text": "Lager", "floorInd": 0}
    steps = [{"command": "elements_create_labels", "params": {"labelsData": [label]}, "note": "Labels the store."}]
    found = open_office.workspace.result("rehearse", change(steps=steps))
    assert "plan" not in found


def test_the_composites_the_rows_name_come_with_their_layers(open_office):
    found = open_office.workspace.result("rehearse", rebuilt(outer_walls(open_office)[0]))
    layers = [
        {"name": "Mineralwolle", "thickness": 0.14, "core": False},
        {"name": "Hochlochziegel", "thickness": 0.38, "core": True},
    ]
    assert found["composites"] == {AW38: {"thickness": 0.52, "layers": layers}}


def test_the_second_preview_reads_the_story_no_more(open_office):
    lists = []
    for wall in outer_walls(open_office):
        open_office.archicad.commands_run.clear()
        found = open_office.workspace.result("rehearse", rebuilt(wall))
        assert len(shapes(found, "context")) > 10
        lists.append("GetElementTable" in open_office.archicad.commands_run)
    assert not all(lists[1:])


def test_pictures_that_cannot_be_read_cost_only_the_pictures(open_office, monkeypatch):
    monkeypatch.setitem(TAPIR, "GetElementTable", broken)
    monkeypatch.setitem(OFFICIAL, "API.GetCompositeAttributes", lambda archicad, given: {"attributes": []})
    found = open_office.workspace.result("rehearse", rebuilt(outer_walls(open_office, -1)[0], name=COMPOSITES[3]))
    assert [one["after"] for one in found["changes"]] == [COMPOSITES[3]]
    assert not {"plan", "composites", "outdatedZones"} & found.keys()


def test_an_answer_too_large_goes_without_its_pictures(monkeypatch):
    monkeypatch.setattr(calls, "RESULT_BYTES", 60)
    assert calls._small_enough({"basis": "b", "plan": "p" * 100}) == {"basis": "b"}


def test_a_new_composite_tells_how_far_each_face_moves_and_measures_it(open_office):
    wall = outer_walls(open_office)[0]
    sections = {
        "before": {"thickness": 0.38, "outerFace": 0.0, "innerFace": 0.38},
        "after": {"thickness": 0.52, "outerFace": 0.0, "innerFace": 0.52},
    }
    assert open_office.workspace.result("rehearse", rebuilt(wall))["changes"][0]["section"] == sections
    found = applied(open_office, rebuilt(wall))
    assert (found["changes"][0]["section"], found["alsoChanged"]) == (sections, [])


def test_a_zone_away_from_the_moving_face_is_not_out_of_date(open_office):
    room_at(open_office, 0.6, story=2)
    wall = outer_walls(open_office, 2)[0]
    assert open_office.workspace.result("rehearse", rebuilt(wall))["outdatedZones"] == []
    height = {"command": "elements_modify_walls", "params": {}}
    height["params"]["wallsWithDetails"] = [{"elementId": {"guid": wall.guid}, "height": 3.0}]
    assert "outdatedZones" not in open_office.workspace.result("rehearse", change(steps=(height,)))


def test_writing_over_a_formula_is_said_and_can_be_taken_back(open_office):
    calculated = f"0.{open_office.archicad.elements[FIRST_DOOR].element_id}"
    written = applied(open_office, change(setting("T2.01", NUMBER)))["changes"][0]
    assert (written["before"], written["beforeStatus"]) == (calculated, "calculated")
    assert (written["after"], written["afterStatus"]) == ("T2.01", "own")
    back = change({"guid": FIRST_DOOR, "property": NUMBER, "useDefault": True})
    preview = open_office.workspace.result("rehearse", back)["changes"][0]
    assert [preview[one] for one in ("before", "beforeStatus", "after", "afterStatus")] == [
        "T2.01",
        "own",
        None,
        "calculated",
    ]
    found = applied(open_office, back)
    assert (found["changes"][0]["after"], found["confirmedElements"]) == (calculated, 1)
    assert open_office.workspace.result("rehearse", back)["unchanged"] == 1


def test_an_undo_that_names_the_calculated_text_gives_the_formula_back_instead_of_fixing_the_text(open_office):
    written = applied(open_office, change(setting("T2.01", NUMBER)))["changes"][0]
    assert written["beforeStatus"] == "calculated"
    undo = change({"guid": FIRST_DOOR, "property": NUMBER, "value": written["before"], "calculated": True})
    assert open_office.workspace.result("rehearse", undo)["changes"][0]["beforeStatus"] == "own"
    found = applied(open_office, undo)["changes"][0]
    assert (found["after"], found["afterStatus"]) == (written["before"], "calculated")


def test_a_value_is_either_given_or_left_to_the_default(open_office):
    both = {**setting(), "useDefault": True}
    neither = {"guid": FIRST_DOOR, "property": FIRE}
    layer = {"guid": FIRST_DOOR, "property": "ModelView_LayerName", "useDefault": True}
    for one in (both, neither, layer):
        assert open_office.workspace.error("rehearse", change(one))["code"] == "invalid"


def test_the_elements_that_did_not_take_a_value_are_counted_and_named(open_office, monkeypatch):
    doors = of_kind(open_office, "Door")

    def all_but_the_last(archicad, given):
        writing.set_property_values(archicad, {"elementPropertyValues": given["elementPropertyValues"][:-1]})
        return {"executionResults": [writing.SUCCESS] * len(given["elementPropertyValues"])}

    monkeypatch.setitem(batch.BATCHABLE, "SetPropertyValuesOfElements", all_but_the_last)
    found = applied(open_office, change(*(setting("EI 90", FIRE, one.guid) for one in doors)))
    assert (found["elements"], found["confirmedElements"]) == (len(doors), len(doors) - 1)
    missed = found["notConfirmed"][0]
    assert (missed["elementId"], missed["after"]) == (doors[-1].element_id, "EI 90")
    assert missed["found"] == missed["before"] != "EI 90"


def test_a_step_that_changed_nothing_is_not_confirmed_by_the_element_still_being_there(open_office, monkeypatch):
    wall = outer_walls(open_office)[0]
    untouched = lambda archicad, given: {"executionResults": [writing.SUCCESS]}  # noqa: E731
    monkeypatch.setitem(batch.BATCHABLE, "ModifyWalls", untouched)
    found = applied(open_office, rebuilt(wall, name=AW25))
    assert (found["elements"], found["confirmedElements"], found["verified"]) == (1, 0, 0)
    assert [(one["guid"], one["after"], one["found"]) for one in found["notConfirmed"]] == [(wall.guid, AW25, None)]


def test_a_preview_asks_archicad_no_more_often_for_many_elements_than_for_one(open_office, monkeypatch):
    asked, run = [], commands._run
    monkeypatch.setattr(
        commands, "_run", lambda archicad, name, *rest: asked.append(name) or run(archicad, name, *rest)
    )
    walls = outer_walls(open_office)
    questions = []
    for wanted in (walls[:1], walls):
        asked.clear()
        open_office.workspace.result("rehearse", rebuilt(*wanted))
        questions.append(asked.count("GetDetailsOfElements") + asked.count("GetPropertyValuesOfElements"))
    assert 0 < questions[1] <= questions[0]

import math

import pytest

from cad_simulator.archicad import PERSONS_CAMERA
from change_requests import NOWHERE, change, moving, rehearsed

pytestmark = pytest.mark.e2e


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements
    archicad.window, archicad.active_story = "FloorPlan", 0
    yield shared_office
    archicad.elements, archicad.window, archicad.selection = before, "3DModel", ()
    archicad.keeps_its_window, archicad.cut_away = False, frozenset()
    archicad.camera = archicad.drawn_camera = dict(PERSONS_CAMERA)
    archicad.is_perspective, archicad.plan_area = True, None
    shared_office.workspace.result("show", {"mode": "clear"})


def of_kind(office, *stories: int, kind: str = "Wall", count: int = 2) -> list[str]:
    found = office.archicad.elements.values()
    return [
        guid for at in stories for guid in [one.guid for one in found if (one.kind, one.story) == (kind, at)][:count]
    ]


def shown(office, guids: list[str], **given) -> tuple[int, str, bool | None]:
    """The person's own press, which takes them to the elements."""
    found = office.workspace.result("show", {"groups": [{"guids": guids}], "bringsIntoView": True, **given})
    assert found["notFound"] == []
    return found["shown"], found["window"], found.get("zoomed")


def asked(office, guids: list[str], **given) -> dict:
    """What the agent shows, or anything that is not the person's press."""
    return office.workspace.result("show", {"groups": [{"guids": guids}], **given})


def view(office) -> tuple[str, int]:
    return office.archicad.window, office.archicad.active_story


def test_what_the_agent_shows_is_painted_where_the_person_looks_and_moves_nothing(office):
    office.archicad.window = "3DModel"
    walls = of_kind(office, 0)
    before = dict(office.archicad.camera)
    found = asked(office, walls)
    assert (found["shown"], found["found"], found["window"]) == (2, 2, "3d")
    assert "zoomed" not in found
    assert view(office) == ("3DModel", 0)
    assert office.archicad.camera == before
    assert set(office.archicad.highlight.colors) == set(walls)


def test_what_the_agent_shows_on_another_story_waits_for_the_person_s_press(office):
    area = office.archicad.plan_area = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    found = asked(office, of_kind(office, 2))
    assert (found["shown"], found["found"], found["onOtherStories"]) == (0, 2, {"2": 2})
    assert (view(office), office.archicad.plan_area) == (("FloorPlan", 0), area)
    assert office.archicad.highlight.colors == {}


def test_what_the_agent_shows_on_the_open_story_keeps_the_person_s_zoom_and_paints_only_there(office):
    area = office.archicad.plan_area = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    found = asked(office, of_kind(office, 0, 2))
    assert (found["shown"], found["found"], found["onOtherStories"]) == (2, 4, {"2": 2})
    assert (view(office), office.archicad.plan_area) == (("FloorPlan", 0), area)
    assert set(office.archicad.highlight.colors) == set(of_kind(office, 0))


def test_a_window_the_agent_names_opens_nothing(office):
    asked(office, of_kind(office, 2), window="3d")
    assert view(office) == ("FloorPlan", 0)


@pytest.mark.parametrize("bring", [False, True])
def test_a_highlight_never_changes_what_the_person_selected(office, bring):
    walls = of_kind(office, 0)
    office.archicad.person_selects(*walls)
    asked(office, of_kind(office, 0, 1, kind="Zone"), bringsIntoView=bring)
    assert set(office.archicad.selection) == set(walls)
    office.workspace.result("show", {"mode": "clear"})
    assert set(office.archicad.selection) == set(walls)


def test_a_highlight_of_rooms_selects_none_of_them(office):
    asked(office, of_kind(office, 0, kind="Zone"))
    assert office.archicad.selection == ()


def test_a_selection_the_agent_makes_stays_where_the_person_looks(office):
    walls = of_kind(office, 0)
    assert asked(office, walls, mode="select")["shown"] == 2
    assert set(office.archicad.selection) == set(walls)
    assert view(office) == ("FloorPlan", 0)


def test_a_selection_of_what_the_person_does_not_see_leaves_theirs_alone(office):
    walls = of_kind(office, 0)
    office.archicad.person_selects(*walls)
    assert asked(office, of_kind(office, 2), mode="select")["shown"] == 0
    assert set(office.archicad.selection) == set(walls)


def test_a_floor_plan_turns_to_the_story_of_the_elements(office):
    walls = of_kind(office, 2)
    assert shown(office, walls) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 2)
    assert set(office.archicad.highlight.colors) == set(walls)


def test_the_model_says_whether_colors_still_lie_over_the_drawing(office):
    shown(office, of_kind(office, 0))
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].highlighted)
    office.workspace.result("show", {"mode": "clear"})
    office.workspace.wait_for(lambda request: request.instances and not request.instances[0].highlighted)


def test_the_picture_has_the_color_of_each_group(office):
    red, green = of_kind(office, 0)
    groups = [{"color": "#d92d20", "guids": [red]}, {"color": "#12b76a", "guids": [green]}]
    plan = office.workspace.result("show", {"groups": groups})["plan"]
    painted = {one["guid"]: one["color"] for one in plan["shapes"] if "color" in one}
    assert painted == {red: "#d92d20", green: "#12b76a"}


def on_white_paper(color: tuple[int, ...]) -> float:
    *grey, alpha = color
    return 255 - alpha / 255 * (255 - sum(grey) / len(grey))


def test_the_elements_not_shown_stay_readable_beside_the_shown_ones(office):
    walls = of_kind(office, 0, count=1)
    shown(office, walls, groups=[{"color": "#d92d20", "guids": walls}])
    rest = office.archicad.highlight.others
    if office.archicad.version == 25:
        assert rest is None
        return
    assert 150 <= on_white_paper(rest) <= 210
    assert on_white_paper(rest) - on_white_paper(office.archicad.highlight.colors[walls[0]]) >= 50


def test_the_3d_window_stays(office):
    office.archicad.window = "3DModel"
    assert shown(office, of_kind(office, 2)) == (2, "3d", True)
    assert view(office) == ("3DModel", 0)


def test_a_person_on_a_floor_plan_keeps_their_story_while_something_is_to_be_seen_there(office):
    assert shown(office, of_kind(office, 0, 1, 2)) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 0)


def test_elements_on_other_stories_only_are_shown_where_most_of_them_are(office):
    zones = [*of_kind(office, 2, kind="Zone", count=1), *of_kind(office, 1, kind="Zone")]
    assert shown(office, zones) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 1)


def test_rooms_shown_on_the_person_s_press_are_not_selected_and_their_view_comes_back(office):
    zones = of_kind(office, 1, kind="Zone")
    area = office.archicad.plan_area = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    assert shown(office, zones) == (2, "plan", True)
    assert office.archicad.selection == ()
    assert office.archicad.plan_area != area
    office.workspace.result("show", {"mode": "clear"})
    assert (view(office), office.archicad.plan_area) == (("FloorPlan", 0), area)
    assert office.archicad.selection == ()


def test_rooms_in_several_colors_keep_them_and_are_not_selected(office):
    first, second = of_kind(office, 1, kind="Zone")
    groups = [{"color": "#d92d20", "guids": [first]}, {"color": "#12b76a", "guids": [second]}]
    office.workspace.result("show", {"groups": groups, "bringsIntoView": True})
    assert set(office.archicad.highlight.colors) == {first, second}
    assert office.archicad.selection == ()


def test_what_the_person_selected_comes_back_with_their_story(office):
    walls = of_kind(office, 0)
    office.archicad.person_selects(*walls)
    assert shown(office, of_kind(office, 1, kind="Zone")) == (2, "plan", True)
    office.workspace.result("show", {"mode": "clear"})
    assert (view(office), set(office.archicad.selection)) == (("FloorPlan", 0), set(walls))


def test_the_view_from_before_an_answer_comes_back_after_a_change_on_another_story(office):
    area = office.archicad.plan_area = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    assert shown(office, of_kind(office, 0, 2)) == (2, "plan", True)
    assert office.archicad.plan_area != area
    office.workspace.result("apply", rehearsed(office, change(steps=(moving(*of_kind(office, 2, count=1)),))))
    office.workspace.result("show", {"mode": "clear"})
    assert (view(office), office.archicad.plan_area) == (("FloorPlan", 0), area)


def test_a_section_gets_its_zoom_back(office):
    office.archicad.window = "Section"
    area = office.archicad.areas["Section"] = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    assert shown(office, of_kind(office, 2)) == (2, "other", True)
    assert office.archicad.areas["Section"] != area
    office.workspace.result("show", {"mode": "clear"})
    assert (office.archicad.window, office.archicad.areas["Section"]) == ("Section", area)


def test_the_story_the_person_moved_to_stays(office):
    assert shown(office, of_kind(office, 1, kind="Zone")) == (2, "plan", True)
    office.archicad.active_story = 2
    office.workspace.result("show", {"mode": "clear"})
    assert view(office) == ("FloorPlan", 2)


def test_a_person_seen_elsewhere_since_stays_where_they_go_back_to_themselves(office):
    office.archicad.plan_area = {"xMin": 1.0, "yMin": 2.0, "xMax": 9.0, "yMax": 7.0}
    assert shown(office, of_kind(office, 1, kind="Zone")) == (2, "plan", True)
    office.archicad.active_story = 0
    office.workspace.result("apply", rehearsed(office, change(steps=(moving(*of_kind(office, 2, count=1)),))))
    office.archicad.active_story = 1
    office.workspace.result("show", {"mode": "clear"})
    assert view(office) == ("FloorPlan", 1)


def test_a_take_back_that_finds_the_person_elsewhere_leaves_them_where_they_go_next(office):
    found = office.workspace.result("apply", rehearsed(office, change(steps=(moving(),))))
    assert shown(office, of_kind(office, 1, kind="Zone")) == (2, "plan", True)
    office.archicad.active_story = 2
    assert office.workspace.result("undo", {"trail": found["trail"]})["takenBack"] is True
    assert view(office) == ("FloorPlan", 2)
    office.archicad.active_story = 1
    office.workspace.result("show", {"mode": "clear"})
    assert view(office) == ("FloorPlan", 1)


def test_colors_taken_off_with_the_view_kept_owe_the_person_no_way_back(office):
    zones = of_kind(office, 1, kind="Zone")
    assert shown(office, zones) == (2, "plan", True)
    office.workspace.result("show", {"mode": "highlight", "groups": [], "zoom": False})
    assert asked(office, zones)["shown"] == 2
    office.workspace.result("show", {"mode": "clear"})
    assert view(office) == ("FloorPlan", 1)


def test_marks_on_stories_the_plan_does_not_show_are_counted(office):
    zones = [*of_kind(office, 0, kind="Zone", count=1), *of_kind(office, 1, kind="Zone")]
    found = office.workspace.result("show", {"groups": [{"guids": zones}], "bringsIntoView": True})
    assert (found["shown"], found["found"], found["onOtherStories"]) == (1, 3, {"1": 2})
    assert set(office.archicad.highlight.colors) == set(zones)


@pytest.mark.parametrize(
    ("window", "stories", "expected"),
    [("plan", (0, 0, 2), ("plan", ("FloorPlan", 0))), ("3d", (2,), ("3d", ("3DModel", 0)))],
)
def test_the_window_can_be_named(office, window, stories, expected):
    office.archicad.window = "3DModel" if window == "plan" else "FloorPlan"
    guids = of_kind(office, *dict.fromkeys(stories))
    assert shown(office, guids, window=window) == (2, expected[0], True)
    assert view(office) == expected[1]


def test_another_window_stays_when_it_shows_the_elements(office):
    office.archicad.window = "Section"
    assert shown(office, of_kind(office, 2)) == (2, "other", True)
    assert office.archicad.window == "Section"
    assert shown(office, of_kind(office, 2, kind="Zone")) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 2)


def test_only_what_the_person_sees_counts_as_shown(office):
    first, second = of_kind(office, 2)
    office.archicad.person_hides(first)
    assert shown(office, [first, second]) == (1, "plan", True)
    assert shown(office, [first, second], zoom=False) == (1, "plan", None)
    office.archicad.person_hides(second)
    assert shown(office, [first, second]) == (0, "plan", False)
    assert office.archicad.highlight.colors == {}


def test_what_the_3d_window_cuts_away_is_not_shown(office):
    walls = of_kind(office, 2)
    office.archicad.cut_away = frozenset(walls)
    assert shown(office, walls, window="3d") == (0, "3d", False)
    assert office.archicad.highlight.colors == {}


def test_an_archicad_that_keeps_its_window_shows_nothing_and_says_so(office):
    office.archicad.keeps_its_window = True
    walls = of_kind(office, 2)
    found = office.workspace.result("show", {"groups": [{"guids": walls}], "bringsIntoView": True})
    assert (found["shown"], found["window"], found["onOtherStories"]) == (0, "plan", {"2": 2})
    assert view(office) == ("FloorPlan", 0)
    pressed = {"groups": [{"guids": of_kind(office, 2)}], "window": "3d", "bringsIntoView": True}
    assert "3D window" in office.workspace.error("show", pressed)["message"]


def test_a_selection_is_made_where_the_elements_are_seen(office):
    walls = of_kind(office, 2)
    assert shown(office, walls, mode="select") == (2, "plan", True)
    assert set(office.archicad.selection) == set(walls)


def test_nothing_found_opens_nothing(office):
    found = office.workspace.result("show", {"groups": [{"guids": [NOWHERE]}], "bringsIntoView": True})
    assert found == {"shown": 0, "notFound": [NOWHERE]}
    assert view(office) == ("FloorPlan", 0)


def test_a_floor_plan_turns_to_the_place_of_the_elements_and_selects_nothing(office):
    walls = of_kind(office, 2)
    assert shown(office, walls)[1:] == ("plan", True)
    area = office.archicad.plan_area
    for one in (corner for guid in walls for corner in office.archicad.elements[guid].corners):
        assert area["xMin"] < one["x"] < area["xMax"]
        assert area["yMin"] < one["y"] < area["yMax"]
    assert office.archicad.selection == ()


def test_the_3d_window_looks_at_the_elements_from_above_and_from_the_same_side(office):
    office.archicad.window = "3DModel"
    shown(office, of_kind(office, 0, 1, 2))
    camera = office.archicad.drawn_camera
    place, target = camera["cameraPosition"], camera["targetPosition"]
    across = math.dist((place["x"], place["y"]), (target["x"], target["y"]))
    assert math.degrees(math.atan2(place["z"] - target["z"], across)) == pytest.approx(30)
    assert place["x"] < target["x"]
    assert place["y"] == pytest.approx(target["y"])
    assert office.archicad.selection == ()


def test_the_person_gets_their_own_view_back(office):
    office.archicad.window = "3DModel"
    shown(office, of_kind(office, 0, 1, 2))
    shown(office, of_kind(office, 2))
    assert office.archicad.drawn_camera["cameraPosition"] != PERSONS_CAMERA["cameraPosition"]
    office.workspace.result("show", {"mode": "clear"})
    assert office.archicad.drawn_camera["cameraPosition"] == PERSONS_CAMERA["cameraPosition"]


def test_a_person_who_moved_meanwhile_stays_where_they_are(office):
    office.archicad.window = "3DModel"
    shown(office, of_kind(office, 0, 1, 2))
    elsewhere = {**PERSONS_CAMERA, "cameraPosition": {"x": 1.0, "y": 2.0, "z": 3.0}}
    office.archicad.camera = office.archicad.drawn_camera = dict(elsewhere)
    office.workspace.result("show", {"mode": "clear"})
    assert office.archicad.drawn_camera == elsewhere


def test_a_view_that_has_the_elements_in_it_does_not_move(office):
    office.archicad.window = "3DModel"
    shown(office, of_kind(office, 0, 1, 2))
    before = dict(office.archicad.camera)
    shown(office, of_kind(office, 0, 1, 2))
    assert office.archicad.camera == before


def test_an_axonometry_stays_one(office):
    office.archicad.window, office.archicad.is_perspective = "3DModel", False
    assert shown(office, of_kind(office, 2)) == (2, "3d", True)
    assert not office.archicad.is_perspective


def test_one_door_is_shown_on_the_plan_where_no_wall_hides_it(office):
    office.archicad.window = "3DModel"
    door = of_kind(office, 2, kind="Door", count=1)
    assert shown(office, door) == (1, "plan", True)
    assert view(office) == ("FloorPlan", 2)
    office.archicad.window = "3DModel"
    assert shown(office, door, window="3d") == (1, "3d", True)

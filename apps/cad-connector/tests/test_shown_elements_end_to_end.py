import pytest

from change_requests import NOWHERE

pytestmark = pytest.mark.e2e


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements
    archicad.window, archicad.active_story = "FloorPlan", 0
    yield shared_office
    archicad.elements, archicad.window, archicad.selection = before, "3DModel", ()
    archicad.keeps_its_window, archicad.cut_away = False, frozenset()


def of_kind(office, *stories: int, kind: str = "Wall", count: int = 2) -> list[str]:
    found = office.archicad.elements.values()
    return [
        guid for at in stories for guid in [one.guid for one in found if (one.kind, one.story) == (kind, at)][:count]
    ]


def shown(office, guids: list[str], **given) -> tuple[int, str, bool | None]:
    found = office.workspace.result("show", {"groups": [{"guids": guids}], **given})
    assert found["notFound"] == []
    return found["shown"], found["window"], found.get("zoomed")


def view(office) -> tuple[str, int]:
    return office.archicad.window, office.archicad.active_story


def test_a_floor_plan_turns_to_the_story_of_the_elements(office):
    walls = of_kind(office, 2)
    assert shown(office, walls) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 2)
    assert set(office.archicad.highlight.colors) == set(walls)


def test_the_3d_window_stays(office):
    office.archicad.window = "3DModel"
    assert shown(office, of_kind(office, 2)) == (2, "3d", True)
    assert view(office) == ("3DModel", 0)


def test_elements_of_several_stories_are_shown_in_3d(office):
    assert shown(office, of_kind(office, 0, 1, 2)) == (6, "3d", True)
    assert office.archicad.window == "3DModel"


def test_what_3d_does_not_show_is_shown_on_the_story_with_the_most_of_it(office):
    zones = [*of_kind(office, 0, kind="Zone", count=1), *of_kind(office, 1, kind="Zone")]
    assert shown(office, zones) == (2, "plan", True)
    assert view(office) == ("FloorPlan", 1)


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
    assert shown(office, of_kind(office, 2))[:2] == (0, "plan")
    asked = {"groups": [{"guids": of_kind(office, 2)}], "window": "3d"}
    assert "3D window" in office.workspace.error("show", asked)["message"]


def test_a_selection_is_made_where_the_elements_are_seen(office):
    walls = of_kind(office, 2)
    assert shown(office, walls, mode="select") == (2, "plan", True)
    assert set(office.archicad.selection) == set(walls)


def test_nothing_found_opens_nothing(office):
    found = office.workspace.result("show", {"groups": [{"guids": [NOWHERE]}]})
    assert found == {"shown": 0, "notFound": [NOWHERE]}
    assert view(office) == ("FloorPlan", 0)

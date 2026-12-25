import pytest

from cad_simulator.archicad import PERSONS_CAMERA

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


@pytest.mark.parametrize("bring", [False, True])
def test_a_highlight_never_changes_what_the_person_selected(office, bring):
    walls = of_kind(office, 0)
    office.archicad.person_selects(*walls)
    asked(office, of_kind(office, 0, 1, kind="Zone"), bringsIntoView=bring)
    assert set(office.archicad.selection) == set(walls)
    office.workspace.result("show", {"mode": "clear"})
    assert set(office.archicad.selection) == set(walls)


def test_a_selection_of_what_the_person_does_not_see_leaves_theirs_alone(office):
    walls = of_kind(office, 0)
    office.archicad.person_selects(*walls)
    assert asked(office, of_kind(office, 2), mode="select")["shown"] == 0
    assert set(office.archicad.selection) == set(walls)

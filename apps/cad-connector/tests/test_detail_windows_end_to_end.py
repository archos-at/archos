import pytest

from cad_simulator.windows import draw_roof_edge, shown_in
from change_requests import change

pytestmark = pytest.mark.e2e
NOTE = "Zeichnet im Detail D-04."


@pytest.fixture
def roof_edge(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements, archicad.windows, list(archicad.undo_steps), archicad.window
    archicad.window = "Section"
    window, drawn = draw_roof_edge(archicad)
    archicad.commands_run.clear()
    yield shared_office, window, drawn
    archicad.elements, archicad.windows, archicad.undo_steps, archicad.window = before


def step(command: str, window: str | None = None, **params) -> dict:
    named = {"databaseId": {"guid": window}} if window else {}
    return {"command": command, "params": {**named, **params}, "note": NOTE}


def carried_out(office, *steps: dict) -> dict:
    wanted = change(steps=steps)
    found = office.workspace.result("rehearse", wanted)
    return office.workspace.result("apply", {**wanted, "basis": found["basis"]})


def test_a_detail_is_read_without_opening_it(roof_edge):
    office, window, drawn = roof_edge
    listed = office.workspace.result("call", {"name": "navigator_get_databases", "params": {"types": ["Detail"]}})
    assert [one["name"] for one in listed["answer"]["databases"]] == ["Attika"]
    everything = {"databases": [{"databaseId": {"guid": window}}]}
    found = office.workspace.result("call", {"name": "elements_get_all_elements", "params": everything})
    assert {one["elementId"]["guid"] for one in found["answer"]["elements"]} == set(drawn.values())
    assert office.archicad.window == "Section"


def test_notes_are_drawn_in_the_detail_and_the_window_of_the_person_stays(roof_edge):
    office, window, drawn = roof_edge
    result = carried_out(
        office,
        step("elements_create_circles", window, circlesData=[{"origin": {"x": 1.79, "y": 0.58}, "radius": 0.03}]),
        step("elements_create_texts", window, textsData=[{"text": "1", "coordinate": {"x": 1.79, "y": 0.58, "z": 0}}]),
    )
    made = [one for one in shown_in(office.archicad, window) if one.guid not in drawn.values()]
    assert [one.kind for one in made] == ["Circle", "Text"]
    assert [(one["type"], one["action"]) for one in result["changes"]] == [("Circle", "create"), ("Text", "create")]
    assert result["unverified"] == 0
    assert "ChangeWindow" not in office.archicad.commands_run
    assert office.archicad.window == "Section"


def test_a_layer_of_the_detail_grows_and_its_label_follows(roof_edge):
    office, window, drawn = roof_edge
    grown = [{"x": x, "y": y} for x, y in ((0, 0.22), (1.8, 0.22), (1.8, 0.42), (0, 0.42))]
    carried_out(
        office,
        step(
            "elements_modify_hatches",
            window,
            hatchesWithDetails=[{"elementId": {"guid": drawn["roof insulation"]}, "coordinates": grown}],
        ),
        step(
            "elements_modify_labels",
            labelsWithDetails=[{"elementId": {"guid": drawn["Dämmung 18 cm"]}, "text": "Dämmung 20 cm"}],
        ),
        step("elements_delete_elements", elements=[{"elementId": {"guid": drawn["drip edge"]}}]),
    )
    elements = office.archicad.elements
    assert elements[drawn["roof insulation"]].details["coordinates"] == grown
    assert elements[drawn["Dämmung 18 cm"]].details["rawText"] == "Dämmung 20 cm"
    assert drawn["drip edge"] not in elements
    assert office.archicad.window == "Section"

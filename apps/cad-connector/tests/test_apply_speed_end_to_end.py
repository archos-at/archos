import re
import time

import pytest

from cad_simulator.attributes import COMPOSITES
from cad_simulator.building import STORIES
from change_requests import change, rehearsed, setting
from test_zone_updates_end_to_end import COMPOSITE, THICK, of_kind, office  # noqa: F401

pytestmark = pytest.mark.e2e
THIN = COMPOSITES[6]
WALLS = 10
MOST_COMMANDS = 16
PHASES = ("project", "plan", "rows", "zones", "baseline", "view", "run", "read back", "view back", "rest")


@pytest.fixture
def walls(office) -> list[str]:  # noqa: F811
    office.archicad.window = "3DModel"
    outer = [one for story in STORIES for one in of_kind(office, "Wall", story.index)]
    return [one.guid for one in outer if one.details["begThickness"] > 0.2][:WALLS]


def rebuilt(walls: list[str], name: str) -> dict:
    return change(*(setting(name, COMPOSITE, one) for one in walls))


def until_noticed(office) -> None:  # noqa: F811
    ends = time.monotonic() + 30
    while {one.guid: one.stamp for one in office.archicad.elements.values()} not in list(
        office.archicad.captured.values()
    ):
        assert time.monotonic() < ends, "The connector did not notice what changed"
        time.sleep(0.05)


def ran_for_the_apply(office, wanted: dict) -> list[str]:  # noqa: F811
    until_noticed(office)
    basis = rehearsed(office, wanted)
    office.archicad.commands_run.clear()
    found = office.workspace.result("apply", basis)
    assert (found["verified"], found["unverified"], found["zonesFollow"]) == (WALLS, 0, True)
    watching = ("GetSelectedElements",)
    return [one for one in list(office.archicad.commands_run) if one not in watching]


def test_ten_walls_are_applied_without_rehearsing_them_again_or_touching_the_view(office, walls):  # noqa: F811
    for name in (THICK, THIN):
        ran = ran_for_the_apply(office, rebuilt(walls, name))
        assert (ran.count("ExecuteCommands"), ran.count("GetElementTable")) == (1, 1)
        assert not {"ChangeWindow", "UpdateZones"} & set(ran)
        office.workspace.result("zones", {"zones": [one.guid for one in of_kind(office, "Zone")]})


def test_the_log_says_where_the_time_of_an_apply_went(office, walls):  # noqa: F811
    office.archicad.seconds_per_command = 0.05
    try:
        ran_for_the_apply(office, rebuilt(walls, THICK))
    finally:
        office.archicad.seconds_per_command = 0.0
    (line,) = [one for one in office.connector.log().splitlines() if re.search(r" apply: completed in \d+ ms \(", one)][
        -1:
    ]
    told = dict(re.findall(r"([a-z ]+?) (\d+)(?:,|;)", line.partition("(")[2]))
    assert {one.strip() for one in told} == set(PHASES)
    spent = {name.strip(): int(ms) for name, ms in told.items()}
    assert spent["run"] >= 50 and spent["read back"] >= 150
    assert int(re.search(r"(\d+) commands", line)[1]) <= MOST_COMMANDS
    assert "Türen EG" not in line

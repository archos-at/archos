import json
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections.abc import Callable
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "tests"))

from cad_simulator.building import FIRST_DOOR
from cad_simulator.server import FIRST_PORT
from change_requests import change, moving, setting
from fake_workspace import FakeWorkspace
from own_network import keep_away_from_archicad
from running_connector import RunningConnector

ELEMENTS, ROUNDS, SELECTIONS = 20_000, 12, 20
WIDTH, FIRE = "General_Width", "Brandschutz/Feuerwiderstand"
NARROW = {"property": WIDTH, "operator": "lt", "value": 0.85}
DOORS = {"types": ["Door"], "stories": [0], "columns": [WIDTH, FIRE]}
READS = {
    "overview": ("overview", {}),
    "elements, filtered, 50 rows": ("elements", {**DOORS, "where": [NARROW], "limit": 50}),
    "elements, 500 rows, 2 columns": ("elements", {"columns": [WIDTH, FIRE], "limit": 500}),
    "elements, one by guid": ("elements", {"guids": [FIRST_DOOR], "columns": [WIDTH]}),
    "properties": ("properties", {"search": "feuer"}),
    "commands": ("commands", {"keywords": ["stairs"]}),
    "command": ("command", {"name": "elements_move_elements"}),
    "call": ("call", {"name": "project_get_stories"}),
    "call, a picture": ("call", {"name": "project_get_current_view_image", "params": {"source": "3DWindow"}}),
    "show": ("show", {"groups": [{"guids": [FIRST_DOOR]}]}),
    "rehearse": ("rehearse", change(setting(), steps=(moving(),))),
    "publish": ("publish", {"fileName": "model.ifc"}),
}


def turn(switch: str, *arguments: str) -> dict:
    request = urllib.request.Request(
        f"http://127.0.0.1:{FIRST_PORT}/simulator/{switch}", data=json.dumps(arguments).encode()
    )
    with urllib.request.urlopen(request) as response:
        return json.load(response)


def timed(run: Callable[[], object]) -> tuple[float, float]:
    before = turn("state")["busySeconds"]
    started = time.perf_counter()
    run()
    whole = time.perf_counter() - started
    return whole * 1000, (turn("state")["busySeconds"] - before) * 1000


def report(name: str, samples: list[tuple[float, float]]) -> None:
    whole, archicad = (statistics.median(column) for column in zip(*samples, strict=True))
    own = statistics.median(total - busy for total, busy in samples)
    slowest = max(total - busy for total, busy in samples)
    print(f"| {name} | {whole:.0f} | {archicad:.0f} | {own:.0f} | {slowest:.0f} |", flush=True)


def measure_calls(workspace: FakeWorkspace) -> None:
    print("| call | whole ms | in the simulator ms | connector's own ms | own, slowest ms |\n|---|---|---|---|---|")
    for name, (kind, asked) in READS.items():
        rounds = 3 if kind == "publish" else ROUNDS
        report(name, [timed(lambda kind=kind, asked=asked: workspace.result(kind, asked)) for _ in range(rounds)])
    applies = []
    for number in range(ROUNDS):
        wanted = change(setting(f"EI {number}"), steps=(moving(),))
        basis = workspace.result("rehearse", wanted)["basis"]
        applies.append(timed(lambda asked={**wanted, "basis": basis}: workspace.result("apply", asked)))
    report("apply", applies)


def measure_selection(workspace: FakeWorkspace) -> None:
    delays = []
    for number in range(SELECTIONS):
        names = [FIRST_DOOR] if number % 2 == 0 else []
        time.sleep(0.6 + 0.037 * number)
        started = time.monotonic()
        turn("select", *names)
        seen = workspace.wait_for(lambda now, guids=names: now.instances[0].selection.guids == guids)
        delays.append((seen.at - started) * 1000)
    print(f"\nselection to sync: median {statistics.median(delays):.0f} ms, slowest {max(delays):.0f} ms")


def main() -> None:
    keep_away_from_archicad()
    simulator = [sys.executable, "-m", "cad_simulator.cli", "run", "--port", str(FIRST_PORT)]
    options = ["--elements", str(ELEMENTS), "--without-schema-check"]
    with subprocess.Popen([*simulator, *options], stdout=subprocess.PIPE, text=True) as running:
        print(running.stdout.readline())
        workspace = FakeWorkspace()
        with tempfile.TemporaryDirectory() as folder:
            connector = RunningConnector(Path(folder), workspace)
            try:
                connector.enroll()
                workspace.wait_for(lambda now: now.instances and now.instances[0].model_revision)
                measure_calls(workspace)
                measure_selection(workspace)
            finally:
                connector.stop()
                workspace.close()
                running.terminate()


if __name__ == "__main__":
    main()

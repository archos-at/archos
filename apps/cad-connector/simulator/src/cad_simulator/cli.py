import argparse
import json
import signal
import urllib.error
import urllib.request
from pathlib import Path

from cad_simulator.archicad import FIRST_VERSION, LAST_VERSION, Archicad
from cad_simulator.building import apartment_building
from cad_simulator.layouts import layout_book
from cad_simulator.recorded import recorded_building, recorded_layouts
from cad_simulator.server import FIRST_PORT, SWITCH_PATH, start_server


def main() -> None:
    parser = argparse.ArgumentParser(prog="cad-simulator", description="Answers Archicad's JSON API without Archicad.")
    modes = parser.add_subparsers(dest="mode", required=True)
    run = modes.add_parser("run", help="open the made-up apartment building")
    run.add_argument("--archicad", type=int, default=LAST_VERSION, choices=range(FIRST_VERSION, LAST_VERSION + 1))
    run.add_argument("--port", type=int, default=None)
    run.add_argument("--elements", type=int, default=1, help="repeat the building until it has this many elements")
    run.add_argument(
        "--model", type=Path, help="open a recorded model instead, e.g. evals/cad_tasks/recorded_model.json"
    )
    run.add_argument("--without-tapir", action="store_true")
    run.add_argument("--without-schema-check", action="store_true", help="skip checking its own answers, for timing")
    turn = modes.add_parser("turn", help="flip a switch of a running simulator, e.g. turn select T-21")
    turn.add_argument("--port", type=int, default=FIRST_PORT)
    turn.add_argument("switch")
    turn.add_argument("arguments", nargs="*")
    given = parser.parse_args()
    _run(given) if given.mode == "run" else _turn(given)


def _run(given: argparse.Namespace) -> None:
    archicad = Archicad(
        version=given.archicad,
        elements=recorded_building(given.model) if given.model else apartment_building(given.elements),
        layouts=recorded_layouts(given.model) if given.model else layout_book(),
        checks_schemas=not given.without_schema_check,
    )
    if given.without_tapir:
        archicad.tapir_version = None
    server = start_server(archicad, given.port)
    print(f"Archicad {archicad.version} with {len(archicad.elements)} elements on port {server.port}", flush=True)
    signal.sigwait({signal.SIGINT, signal.SIGTERM})


def _turn(given: argparse.Namespace) -> None:
    body = json.dumps(given.arguments).encode()
    request = urllib.request.Request(f"http://127.0.0.1:{given.port}{SWITCH_PATH}{given.switch}", data=body)
    try:
        with urllib.request.urlopen(request) as response:
            print(json.dumps(json.load(response), indent=2, ensure_ascii=False))
    except urllib.error.HTTPError as error:
        raise SystemExit(json.load(error)["error"]) from error


if __name__ == "__main__":
    main()

import argparse
import asyncio
import contextlib
import logging
import signal
import sys

from cad_connector.addon_pipe import AddonPipe, take_over_stdout
from cad_connector.connector import Connector, is_running, shown_status
from cad_connector.credentials import CredentialStore, NoCredentialStore
from cad_connector.enrolment import Enrolment, NotEnrolled
from cad_connector.failures import note_failure
from cad_connector.machine_files import for_workspace, log_to_file, remember_workspace, remembered_workspace
from cad_connector.machine_offer import wake
from cad_connector.official_server_process import ARGUMENT, run_official_server
from cad_connector.process_guard import end_children_with_this_process
from cad_connector.product import CONNECTOR_VERSION, PRODUCT_NAME
from cad_connector.self_update import NEWER_EXIT_CODE
from cad_connector.session import Status
from cad_connector.workspace import NotSecure, Workspace, workspace_origin

log = logging.getLogger("cad_connector")
MACHINE_UPDATE = "machine-update"


def main() -> None:
    if sys.argv[1:2] == [ARGUMENT]:
        run_official_server(sys.argv[2:])
        return
    if sys.argv[1:] == [MACHINE_UPDATE]:
        _machine_update()
    given = _arguments()
    try:
        origin = workspace_origin(given.workspace or remembered_workspace())
        given.action(origin, given)
    except (NotSecure, NoCredentialStore, NotEnrolled) as error:
        raise SystemExit(str(error)) from error


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="cad-connector", description=f"Connects the Archicad on this computer with {PRODUCT_NAME}."
    )
    parser.add_argument("--version", action="version", version=CONNECTOR_VERSION)
    shared = argparse.ArgumentParser(add_help=False)
    shared.add_argument("--workspace", help="the address of the workspace; the last one used when left out")
    actions = parser.add_subparsers(required=True, metavar="command")
    connect = actions.add_parser("connect", parents=[shared], help="connect this computer with a one-time code")
    connect.add_argument("code")
    connect.add_argument("--yes", action="store_true", help="do not ask before the connection is kept")
    connect.set_defaults(action=_connect)
    run = actions.add_parser("run", parents=[shared], help="stay connected until stopped")
    run.add_argument("--parent", choices=["terminal", "addon"], default="terminal")
    run.add_argument("--pipe", type=int, help="the version of the add-on's pipe, which the add-on names when it starts")
    run.set_defaults(action=_run)
    status = actions.add_parser("status", parents=[shared], help="show the connection")
    status.set_defaults(action=_status)
    disconnect = actions.add_parser("disconnect", parents=[shared], help="end the connection of this computer")
    disconnect.set_defaults(action=_disconnect)
    actions.add_parser(MACHINE_UPDATE, help="as root on macOS: install the release offered to this computer")
    return parser.parse_args()


def _machine_update() -> None:
    from cad_connector.machine_updater import run_machine_update

    raise SystemExit(run_machine_update())


def _connect(origin: str, given: argparse.Namespace) -> None:
    log_to_file()
    asyncio.run(_connected(origin, given.code, given.yes))
    remember_workspace(origin)


async def _connected(origin: str, code: str, sure: bool) -> None:
    workspace = Workspace(origin)
    enrolment = Enrolment(workspace, CredentialStore(origin), lambda: None)
    try:
        found = await enrolment.redeem(code)
        question = f"Connect this computer with {found.person_name}, {found.organization_name}? [y/N] "
        if not sure and (await asyncio.to_thread(input, question)).strip().lower() not in ("y", "yes", "j", "ja"):
            await enrolment.discard()
            raise NotEnrolled("Not connected.")
        await enrolment.confirm()
        print(f"Connected with {found.person_name}, {found.organization_name}. Start it with: cad-connector run")
    finally:
        await workspace.close()


def _run(origin: str, given: argparse.Namespace) -> None:
    job = end_children_with_this_process()
    log_to_file()
    log.info("The connector %s starts for %s.", CONNECTOR_VERSION, given.parent)
    newer = False
    try:
        if given.parent == "addon":
            pipe = AddonPipe(sys.stdin.buffer.raw, take_over_stdout(), origin, given.pipe)
            asyncio.run(pipe.run())
            newer = pipe.connector.newer_staged
        else:
            with contextlib.suppress(KeyboardInterrupt):
                asyncio.run(_run_in_terminal(origin))
    except Exception as error:
        log.error("The connector stopped: %s", type(error).__name__)
        note_failure(error, "connection")
        raise
    log.info("The connector stopped.")
    del job
    if newer:
        raise SystemExit(NEWER_EXIT_CODE)
    if given.parent == "addon":
        wake()


async def _run_in_terminal(origin: str) -> None:
    running = asyncio.current_task()
    if sys.platform != "win32":
        asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, running.cancel)
    with contextlib.suppress(asyncio.CancelledError):
        await Connector(origin, _print_status).run()


def _print_status(status: Status) -> None:
    who = f" as {status.person_name}, {status.organization_name}" if status.person_name else ""
    note = f": {status.message}" if status.message else ""
    print(f"{status.state}{who}{note}", flush=True)


def _status(origin: str, given: argparse.Namespace) -> None:
    credential = CredentialStore(origin).read()
    if credential is None:
        print(f"Not connected with {origin}.")
        return
    print(f"Connected with {origin} as {credential.person_name}, {credential.organization_name}.")
    status = shown_status(for_workspace(origin, "status.json"))
    if status is None or not is_running(origin):
        print("The connector is not running.")
        return
    print(f"The connector is running: {status.state}." + (f" {status.message}" if status.message else ""))


def _disconnect(origin: str, given: argparse.Namespace) -> None:
    asyncio.run(_disconnected(origin))
    print("Disconnected.")


async def _disconnected(origin: str) -> None:
    workspace = Workspace(origin)
    try:
        await Enrolment(workspace, CredentialStore(origin), lambda: None).leave()
    finally:
        await workspace.close()

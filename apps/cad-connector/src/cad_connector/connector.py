import asyncio
import contextlib
import json
import logging
from collections.abc import Callable
from dataclasses import asdict, dataclass, field, fields, replace
from pathlib import Path

from cad_connector.bridge import Bridge
from cad_connector.credentials import CredentialStore
from cad_connector.enrolment import Enrolment
from cad_connector.leadership import Leadership
from cad_connector.machine_files import for_workspace, write_whole
from cad_connector.model_watch import ModelWatch
from cad_connector.self_update import RestartForNewer, SelfUpdate
from cad_connector.session import Session, Status
from cad_connector.workspace import Workspace

log = logging.getLogger(__name__)
FOLLOW_SECONDS = 1.0


@dataclass
class Connector:
    origin: str
    tell: Callable[[Status], None]
    pipe: int | None = None
    newer_staged: bool = False
    workspace: Workspace = field(init=False)
    enrolment: Enrolment = field(init=False)
    session: Session | None = None
    standing: Status = Status("starting")
    followed: Status | None = None
    status_path: Path = field(init=False)
    leadership: Leadership = field(init=False)

    def __post_init__(self) -> None:
        self.workspace = Workspace(self.origin)
        credentials = CredentialStore(self.origin)
        self.enrolment = Enrolment(self.workspace, credentials, self._credential_changed)
        self.status_path = for_workspace(self.origin, "status.json")
        self.leadership = Leadership(for_workspace(self.origin, "lock"))

    async def run(self) -> None:
        self.tell(Status("starting"))
        try:
            await self._follow_until_leader()
            await self._lead()
        except* RestartForNewer:
            log.info("A newer connector is staged; this one ends so that it starts.")
            self.newer_staged = True
        finally:
            self.leadership.give_up()
            await self.workspace.close()

    async def _lead(self) -> None:
        bridge = Bridge()
        watch = ModelWatch(bridge)
        self.session = Session(self.workspace, self.enrolment.credentials, watch, self._announce)
        self.session.self_update = SelfUpdate(
            self.origin, self.pipe, self.session.calls_running, self.session.quiet, watch.news.set
        )
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(watch.run())
                tasks.create_task(self.session.run())
                tasks.create_task(self.session.self_update.run())
        finally:
            await bridge.close()
            with contextlib.suppress(PermissionError):
                await asyncio.to_thread(self.status_path.unlink, missing_ok=True)

    async def say_goodbye(self) -> None:
        if self.session is not None:
            await self.session.say_goodbye()

    async def _follow_until_leader(self) -> None:
        while not self.leadership.take():
            status = await asyncio.to_thread(shown_status, self.status_path)
            if status is not None and status != self.followed:
                self.followed = status
                self._say(status)
            await asyncio.sleep(FOLLOW_SECONDS)

    def _announce(self, status: Status) -> None:
        log.info("The connection is %s.", status.state)
        write_whole(self.status_path, json.dumps(asdict(status)))
        self._say(status)

    def _say(self, status: Status) -> None:
        self.standing = status
        self.tell(status)

    def retell(self, message: str | None = None, reason: str | None = None) -> None:
        """After a sign-in that came to nothing: what stood before it stands on, with why it came to nothing."""
        standing = self.standing
        if standing.state == "starting":
            standing = replace(standing, state="not-connected")
        if message is not None and standing.state != "problem":
            standing = replace(standing, message=message, reason=reason)
        self.tell(standing)

    def _credential_changed(self) -> None:
        if self.session is not None:
            self.session.start_over()
        elif self.standing.state != "not-connected":
            self.followed = None


def is_running(origin: str) -> bool:
    leadership = Leadership(for_workspace(origin, "lock"))
    free = leadership.take()
    leadership.give_up()
    return not free


def shown_status(path: Path) -> Status | None:
    try:
        told = json.loads(path.read_text(encoding="utf-8"))
        return Status(**{one.name: told[one.name] for one in fields(Status) if one.name in told})
    except (FileNotFoundError, PermissionError):
        return None

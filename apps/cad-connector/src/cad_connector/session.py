import asyncio
import contextlib
import logging
import random
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Literal

from cad_connector.calls import run_call
from cad_connector.credentials import Credential, CredentialStore, NoCredentialStore
from cad_connector.machine_policy import machine_policy
from cad_connector.machine_reports import Reporting
from cad_connector.model_sharing import ModelSharing
from cad_connector.model_watch import ModelWatch
from cad_connector.product import CONNECTOR_VERSION
from cad_connector.self_update import SelfUpdate
from cad_connector.wire import WAIT_SECONDS, Binding, CallError, CallFailed, Completed, Failed, SyncRequest, Telemetry
from cad_connector.workspace import Rejected, Synced, Unauthorized, Unreachable, Workspace, backoff_seconds

log = logging.getLogger(__name__)
State = Literal["starting", "not-connected", "connecting", "connected", "offline", "problem"]
HEARTBEAT_SECONDS = 10.0
CREDENTIAL_SECONDS = 2.0
GOODBYE_SECONDS = 1.5
WRONG_REQUEST = "The workspace did not accept this connector's request ({}). The connector may need an update."


@dataclass(frozen=True)
class Status:
    state: State
    person_name: str | None = None
    organization_name: str | None = None
    project_name: str | None = None
    message: str | None = None
    reason: str | None = None
    telemetry: Telemetry = "on"


@dataclass
class Session:
    workspace: Workspace
    credentials: CredentialStore
    watch: ModelWatch
    tell: Callable[[Status], None]
    status: Status = Status("starting")
    bindings: tuple[Binding, ...] = ()
    takes: frozenset[str] = frozenset()
    calls: asyncio.Queue[tuple[Synced, Credential]] = field(default_factory=asyncio.Queue)
    open_calls: int = 0
    unanswered: set[str] = field(default_factory=set)
    received: set[str] = field(default_factory=set)
    wake: asyncio.Event = field(default_factory=asyncio.Event)
    quiet: asyncio.Event = field(default_factory=asyncio.Event)
    failures: int = 0
    refused_token: str | None = None
    token: str | None = None
    self_update: SelfUpdate | None = None
    sharing: ModelSharing = field(init=False)
    reporting: Reporting = field(init=False)

    def __post_init__(self) -> None:
        self.sharing = ModelSharing(self)
        self.reporting = Reporting(self)

    @property
    def busy(self) -> bool:
        return self.open_calls > 0

    def calls_running(self) -> bool:
        return self.busy or bool(self.unanswered)

    def _settle_quiet(self) -> None:
        if self.calls_running():
            self.quiet.clear()
        else:
            self.quiet.set()

    async def run(self) -> None:
        self._settle_quiet()
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(self._work())
            tasks.create_task(self._stay_connected())
            tasks.create_task(self.sharing.run())
            tasks.create_task(self.reporting.run())

    def start_over(self) -> None:
        self.status = Status("starting")
        self.wake.set()

    async def _stay_connected(self) -> None:
        while True:
            try:
                credential = await asyncio.to_thread(self.credentials.read)
            except NoCredentialStore as error:
                self._show(Status("problem", message=str(error), reason="no_key_store"))
                await self._rest(CREDENTIAL_SECONDS)
                continue
            if credential is None or credential.token == self.refused_token:
                self.bindings, self.token = (), None
                if self.status.state != "not-connected":
                    self._show(Status("not-connected"))
                await self._rest(CREDENTIAL_SECONDS)
                continue
            if self.status.state in ("starting", "not-connected", "problem"):
                self._show(self._status("connecting", credential))
                await self.watch.first_look.wait()
            await self._sync_once(credential)

    async def _sync_once(self, credential: Credential) -> None:
        try:
            synced = await self._sync(credential)
        except Unauthorized:
            await self._forget(credential)
        except Unreachable as error:
            self.failures += 1
            self._show(self._status("offline", credential, str(error)))
            await self._rest(backoff_seconds(self.failures, random.random()))
        except (Rejected, ValueError) as error:
            self.failures += 1
            detail = str(getattr(error, "status", "unreadable answer"))
            self._show(self._status("problem", credential, WRONG_REQUEST.format(detail), "connector_outdated"))
            await self._rest(backoff_seconds(self.failures, random.random()))
        else:
            self.failures = 0
            await self._take(synced, credential)

    async def _sync(self, credential: Credential) -> Synced | None:
        self.wake.clear()
        waits = 0 if self.busy or self.status.state != "connected" else WAIT_SECONDS
        request = self._report(busy=self.busy, wait_seconds=waits)
        asking = asyncio.create_task(self._send(credential.token, request))
        woken = asyncio.create_task(self.wake.wait())
        telling = asyncio.create_task(self._tell_news(credential))
        try:
            await asyncio.wait(
                {asking} if request.busy else {asking, woken, telling}, return_when=asyncio.FIRST_COMPLETED
            )
            if not asking.done() and telling.done():
                await telling
            return await asking if asking.done() else None
        finally:
            for one in (asking, woken, telling):
                one.cancel()
            await asyncio.wait({asking, woken, telling})

    async def _tell_news(self, credential: Credential) -> None:
        while True:
            await self.watch.news.wait()
            told = await self._send(credential.token, self._report(busy=True, wait_seconds=0))
            self._connected(told, credential)

    def _report(self, *, busy: bool, wait_seconds: int) -> SyncRequest:
        self.watch.news.clear()
        reported = self.watch.standing()
        updating = self.self_update
        request = SyncRequest(
            connector_version=CONNECTOR_VERSION,
            busy=busy,
            working_on=sorted(self.unanswered),
            wait_seconds=wait_seconds,
            instances=self.watch.open_instances.reports(),
            problems=self.watch.open_instances.problems(),
            telemetry=machine_policy().telemetry,
            machine_updates=updating.machine_updates() if updating else None,
            updates=updating.outbox.pending() if updating else [],
            addon_version=updating.addon_version() if updating else None,
        )
        self.watch.reported = reported
        return request

    async def _send(self, token: str, request: SyncRequest) -> Synced:
        synced = await self.workspace.sync(token, request)
        if self.self_update is not None:
            self.self_update.outbox.told(request.updates)
            self.self_update.offered(synced.response.update)
        return synced

    async def say_goodbye(self) -> None:
        """The workspace hears at once that the model closed, unless another Archicad here takes over."""
        if self.status.state != "connected" or len(self.watch.open_instances.by_port) > 1:
            return
        credential = await asyncio.to_thread(self.credentials.read)
        if credential is None:
            return
        self.watch.open_instances.by_port = {}
        with contextlib.suppress(Unauthorized, Unreachable, Rejected, ValueError, TimeoutError):
            async with asyncio.timeout(GOODBYE_SECONDS):
                goodbye = self._send(credential.token, self._report(busy=True, wait_seconds=0))
                await asyncio.gather(self.sharing.say_goodbye(), goodbye)

    def _connected(self, synced: Synced, credential: Credential) -> None:
        self.bindings, self.token = tuple(synced.response.bindings), credential.token
        self.takes = frozenset(synced.response.takes)
        self._show(self._status("connected", credential))

    async def _take(self, synced: Synced | None, credential: Credential) -> None:
        if synced is None:
            return
        self._connected(synced, credential)
        call = synced.response.call
        if call is not None and call.id not in self.received:
            self.received.add(call.id)
            self.unanswered.add(call.id)
            self.open_calls += 1
            self._settle_quiet()
            self.watch.nobody_asks.clear()
            self.calls.put_nowait((synced, credential))
        if self.busy:
            await self._rest_until_news(HEARTBEAT_SECONDS)

    async def _work(self) -> None:
        async with asyncio.TaskGroup() as tasks:
            while True:
                synced, credential = await self.calls.get()
                archicad_is_free = asyncio.Event()
                tasks.create_task(self._work_on(synced, credential.token, archicad_is_free))
                await archicad_is_free.wait()
                self.open_calls -= 1
                self._settle_quiet()
                if not self.busy:
                    self.watch.nobody_asks.set()
                self.wake.set()

    async def _work_on(self, synced: Synced, token: str, archicad_is_free: asyncio.Event) -> None:
        call = synced.response.call

        async def send_file(data: bytes) -> None:
            archicad_is_free.set()
            await self._send_file(token, call.id, data)

        async def still_connected() -> None:
            await self._ask_whether_connected(token)

        try:
            outcome = await run_call(call, synced.call_seconds, self.watch.open_instances, send_file, still_connected)
            await self._answer(token, call.id, outcome)
        finally:
            self.unanswered.discard(call.id)
            self._settle_quiet()
            archicad_is_free.set()

    async def _ask_whether_connected(self, token: str) -> None:
        """Asked right before a change is written: the connection may have been ended since the change was taken."""
        try:
            await self._send(token, self._report(busy=True, wait_seconds=0))
        except Unauthorized as error:
            raise CallFailed(
                "unavailable", "The connection of this computer was ended. Nothing was written."
            ) from error
        except (Unreachable, Rejected, ValueError):
            log.info("Whether the connection still stands could not be asked.")

    async def _send_file(self, token: str, call_id: str, data: bytes) -> None:
        try:
            await self._until_accepted(lambda: self.workspace.send_file(token, call_id, data))
        except Rejected as error:
            raise CallFailed("internal", f"The workspace did not take the file ({error.status}).") from error

    async def _answer(self, token: str, call_id: str, outcome: Completed | Failed) -> None:
        try:
            await self._until_accepted(lambda: self.workspace.send_result(token, call_id, outcome))
        except Rejected as error:
            log.error("The workspace did not take the answer to call %s: %d", call_id, error.status)
            changed = outcome.error.changed if isinstance(outcome, Failed) else "all"
            message = f"The workspace did not take the connector's answer ({error.status})."
            await self._answer_plainly(token, call_id, CallError(code="internal", message=message, changed=changed))
        except Unauthorized:
            log.info("The answer to call %s was not sent: the connection ended.", call_id)

    async def _answer_plainly(self, token: str, call_id: str, error: CallError) -> None:
        try:
            await self._until_accepted(lambda: self.workspace.send_result(token, call_id, Failed(error=error)))
        except (Rejected, Unauthorized):
            log.error("The workspace did not take the failure of call %s either.", call_id)

    async def _until_accepted(self, send: Callable[[], Awaitable[None]]) -> None:
        failures = 0
        while True:
            try:
                return await send()
            except Unreachable:
                failures += 1
                await asyncio.sleep(backoff_seconds(failures - 1, random.random()))

    async def _forget(self, credential: Credential) -> None:
        log.info("The workspace ended this connection.")
        self.refused_token = credential.token
        stored = await asyncio.to_thread(self.credentials.read)
        if stored is not None and stored.token == credential.token:
            await asyncio.to_thread(self.credentials.forget)
        elif stored is not None:
            return
        self._show(Status("not-connected", message="The connection was ended in the workspace."))

    async def _rest(self, seconds: float) -> None:
        try:
            async with asyncio.timeout(seconds):
                await self.wake.wait()
        except TimeoutError:
            return
        self.wake.clear()

    async def _rest_until_news(self, seconds: float) -> None:
        news, rest = asyncio.create_task(self.watch.news.wait()), asyncio.create_task(self._rest(seconds))
        try:
            await asyncio.wait({news, rest}, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for one in (news, rest):
                one.cancel()
            await asyncio.wait({news, rest})

    def _status(
        self, state: State, credential: Credential, message: str | None = None, reason: str | None = None
    ) -> Status:
        names = {one.project_key: one.project_name for one in self.bindings}
        keys = [one.project_key for one in self.watch.open_instances.reports()]
        project = next((names[key] for key in keys if key in names), None)
        return Status(state, credential.person_name, credential.organization_name, project, message, reason)

    def _show(self, status: Status) -> None:
        status = replace(status, telemetry=machine_policy().telemetry)
        if status != self.status:
            self.status = status
            self.tell(status)

import asyncio
import logging
import os
import sys
import threading
from dataclasses import dataclass, field
from typing import IO, Literal

from pydantic import TypeAdapter, ValidationError

from cad_connector.connector import Connector
from cad_connector.enrolment import NotEnrolled
from cad_connector.session import Status
from cad_connector.wire import Answer, Wire

log = logging.getLogger(__name__)


class Enroll(Answer):
    type: Literal["enroll"]
    code: str


class Confirmed(Answer):
    type: Literal["confirmed"]
    yes: bool


class Leave(Answer):
    type: Literal["leave"]


class Quit(Answer):
    type: Literal["quit"]


class StatusLine(Wire):
    type: Literal["status"] = "status"
    state: str
    person_name: str | None
    organization_name: str | None
    project_name: str | None
    message: str | None
    reason: str | None


class ConfirmLine(Wire):
    type: Literal["confirm"] = "confirm"
    person_name: str
    organization_name: str


FromAddon = TypeAdapter(Enroll | Confirmed | Leave | Quit)


def take_over_stdout() -> IO[bytes]:
    pipe = os.fdopen(os.dup(sys.stdout.fileno()), "wb", buffering=0)
    nowhere = os.open(os.devnull, os.O_WRONLY)
    os.dup2(nowhere, sys.stdout.fileno())
    os.close(nowhere)
    return pipe


@dataclass
class AddonPipe:
    source: IO[bytes]
    target: IO[bytes]
    origin: str
    connector: Connector = field(init=False)
    lines: asyncio.Queue[bytes] = field(default_factory=asyncio.Queue)

    async def run(self) -> None:
        self.connector = Connector(self.origin, self.tell)
        loop = asyncio.get_running_loop()
        threading.Thread(target=self._read, args=(loop,), daemon=True).start()
        running = asyncio.create_task(self.connector.run())
        listening = asyncio.create_task(self._listen())
        done, waiting = await asyncio.wait({running, listening}, return_when=asyncio.FIRST_COMPLETED)
        if running in waiting:
            await self.connector.say_goodbye()
        for one in waiting:
            one.cancel()
        await asyncio.gather(*waiting, return_exceptions=True)
        for one in done:
            one.result()

    def _read(self, loop: asyncio.AbstractEventLoop) -> None:
        for line in iter(self.source.readline, b""):
            loop.call_soon_threadsafe(self.lines.put_nowait, line)
        loop.call_soon_threadsafe(self.lines.put_nowait, b"")

    async def _listen(self) -> None:
        while line := await self.lines.get():
            try:
                message = FromAddon.validate_json(line)
            except ValidationError:
                log.warning("The add-on sent a line the connector does not know.")
                continue
            if isinstance(message, Quit):
                return
            try:
                await self._answer(message)
            except NotEnrolled as error:
                self.tell(Status("not-connected", message=str(error)))

    async def _answer(self, message: Enroll | Confirmed | Leave) -> None:
        enrolment = self.connector.enrolment
        if isinstance(message, Leave):
            await enrolment.leave()
            self.tell(Status("not-connected"))
            return
        if isinstance(message, Enroll):
            self.tell(Status("connecting"))
            redeemed = await enrolment.redeem(message.code)
            self._write(ConfirmLine(person_name=redeemed.person_name, organization_name=redeemed.organization_name))
            return
        if message.yes:
            await enrolment.confirm()
            return
        await enrolment.discard()
        self.tell(Status("not-connected"))

    def tell(self, status: Status) -> None:
        self._write(
            StatusLine(
                state=status.state,
                person_name=status.person_name,
                organization_name=status.organization_name,
                project_name=status.project_name,
                message=status.message,
                reason=status.reason,
            )
        )

    def _write(self, line: Wire) -> None:
        try:
            self.target.write(line.model_dump_json(by_alias=True).encode() + b"\n")
        except OSError:
            log.info("The add-on does not listen any more.")

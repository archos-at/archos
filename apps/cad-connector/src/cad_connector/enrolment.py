import asyncio
import contextlib
import logging
from collections.abc import Callable
from dataclasses import dataclass

from cad_connector.credentials import Credential, CredentialStore, NoCredentialStore
from cad_connector.wire import EnrollResponse
from cad_connector.workspace import Rejected, Unauthorized, Unreachable, Workspace

log = logging.getLogger(__name__)
CONFIRM_SECONDS = 600
BAD_CODE = "The code is not valid any more. Create a new one in the workspace."


class NotEnrolled(Exception):
    pass


@dataclass
class Enrolment:
    workspace: Workspace
    credentials: CredentialStore
    changed: Callable[[], None]
    pending: EnrollResponse | None = None
    expiry: asyncio.TimerHandle | None = None

    async def redeem(self, code: str) -> EnrollResponse:
        await self.discard()
        try:
            self.pending = await self.workspace.enroll(code)
        except (Rejected, Unauthorized) as error:
            raise NotEnrolled(BAD_CODE) from error
        except Unreachable as error:
            raise NotEnrolled(str(error)) from error
        loop = asyncio.get_running_loop()
        self.expiry = loop.call_later(CONFIRM_SECONDS, lambda: loop.create_task(self.discard()))
        return self.pending

    async def confirm(self) -> bool:
        redeemed = self._taken()
        if redeemed is None:
            return False
        before = await asyncio.to_thread(self.credentials.read)
        credential = Credential(
            token=redeemed.token,
            person_name=redeemed.person_name,
            organization_name=redeemed.organization_name,
        )
        try:
            await asyncio.to_thread(self.credentials.write, credential)
        except NoCredentialStore as error:
            await self._leave(credential.token)
            raise NotEnrolled(str(error)) from error
        if before is not None:
            await self._leave(before.token)
        self.changed()
        return True

    async def discard(self) -> None:
        redeemed = self._taken()
        if redeemed is not None:
            await self._leave(redeemed.token)

    async def leave(self) -> None:
        await self.discard()
        credential = await asyncio.to_thread(self.credentials.read)
        await asyncio.to_thread(self.credentials.forget)
        if credential is not None:
            await self._leave(credential.token)
        self.changed()

    def _taken(self) -> EnrollResponse | None:
        redeemed, self.pending = self.pending, None
        if self.expiry is not None:
            self.expiry.cancel()
            self.expiry = None
        return redeemed

    async def _leave(self, token: str) -> None:
        with contextlib.suppress(Unauthorized, Rejected):
            try:
                await self.workspace.leave(token)
            except Unreachable:
                log.warning("The workspace could not be told that a connection ended.")

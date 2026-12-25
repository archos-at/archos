import asyncio
from dataclasses import dataclass, field

from cad_connector.official_server import OfficialServer, ServerGone, start_official_server


@dataclass
class Bridge:
    current: OfficialServer | None = None
    starting: asyncio.Lock = field(default_factory=asyncio.Lock)
    closed: bool = False

    async def server(self) -> OfficialServer:
        if self.current is not None and self.current.running:
            return self.current
        async with self.starting:
            if self.closed:
                raise ServerGone("The connector is stopping.")
            if self.current is not None and self.current.running:
                return self.current
            if self.current is not None:
                await self.current.stop()
            self.current = await start_official_server()
            return self.current

    async def close(self) -> None:
        self.closed = True
        async with self.starting:
            if self.current is not None:
                await self.current.stop()
                self.current = None

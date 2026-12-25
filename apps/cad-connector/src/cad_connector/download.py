import asyncio
import logging
import random
from collections.abc import Awaitable, Callable
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx

from cad_connector.wire import DownloadReason
from cad_connector.workspace import backoff_seconds

log = logging.getLogger(__name__)
TRIES = 6
MOST_HOPS = 5
REDIRECTS = (301, 302, 303, 307, 308)


def pause_after(failures: int) -> float:
    return backoff_seconds(failures, random.random()) * 6


class DownloadFailed(Exception):
    def __init__(self, reason: DownloadReason, detail: str) -> None:
        super().__init__(detail)
        self.reason = reason


class Interrupted(Exception):
    pass


def may_fetch(address: str, origin: str) -> bool:
    """Over https, or from the workspace's own origin, which may be a local one without TLS."""
    parts = urlsplit(address)
    own = f"{parts.scheme}://{parts.netloc}".lower() == origin
    return bool(parts.hostname) and not parts.username and not parts.password and (parts.scheme == "https" or own)


async def download(
    client: httpx.AsyncClient,
    address: str,
    origin: str,
    target: Path,
    size: int,
    quiet: Callable[[], Awaitable[None]],
    calls_running: Callable[[], bool],
    pause: Callable[[int], float] = pause_after,
) -> None:
    """Fetches `size` bytes into `target`, going on from what is there after a pause for a call or a failure."""
    failures = 0
    while True:
        await quiet()
        try:
            await _fetch_rest(client, address, origin, target, size, calls_running)
            return
        except Interrupted:
            log.info("The download pauses while a call runs.")
        except (httpx.TransportError, DownloadFailed) as error:
            failures += 1
            reason = error.reason if isinstance(error, DownloadFailed) else "download"
            if reason != "download" or failures >= TRIES:
                raise DownloadFailed(reason, str(error)) from error
            log.info("The download failed (%s); it tries again.", type(error).__name__)
            await asyncio.sleep(pause(failures))


async def _fetch_rest(
    client: httpx.AsyncClient, address: str, origin: str, target: Path, size: int, calls_running: Callable[[], bool]
) -> None:
    have = await asyncio.to_thread(_kept_bytes, target, size)
    if have == size:
        return
    async with _opened(client, address, origin, have) as response:
        if response.status_code == 200:
            have = 0
        elif response.status_code != 206 or not _continues(response, have):
            raise DownloadFailed("download", f"The download answered {response.status_code}.")
        with target.open("r+b" if have else "wb") as sink:
            sink.seek(have)
            sink.truncate()
            async for chunk in response.aiter_bytes():
                have += len(chunk)
                if have > size:
                    raise DownloadFailed("size", "The download is larger than the release says.")
                sink.write(chunk)
                if calls_running():
                    raise Interrupted
    if have != size:
        raise DownloadFailed("download", "The download ended early.")


def _kept_bytes(target: Path, size: int) -> int:
    have = target.stat().st_size if target.exists() else 0
    if have > size:
        target.unlink()
        return 0
    return have


def _continues(response: httpx.Response, have: int) -> bool:
    return response.headers.get("content-range", "").startswith(f"bytes {have}-")


class _opened:
    """Follows redirects by hand, so that every address on the way is one the connector may fetch."""

    def __init__(self, client: httpx.AsyncClient, address: str, origin: str, have: int) -> None:
        self.client, self.address, self.origin, self.have = client, address, origin, have
        self.response: httpx.Response | None = None

    async def __aenter__(self) -> httpx.Response:
        address = self.address
        headers = {"Range": f"bytes={self.have}-"} if self.have else {}
        for _ in range(MOST_HOPS + 1):
            if not may_fetch(address, self.origin):
                raise DownloadFailed("download", "The download leads to an address the connector does not fetch.")
            request = self.client.build_request("GET", address, headers=headers)
            self.response = await self.client.send(request, stream=True)
            if self.response.status_code not in REDIRECTS:
                return self.response
            address = urljoin(address, self.response.headers.get("location", ""))
            await self.response.aclose()
        raise DownloadFailed("download", "The download is redirected too often.")

    async def __aexit__(self, *exception: object) -> None:
        if self.response is not None:
            await self.response.aclose()

import platform
import re
import socket
import ssl
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

import httpx
import truststore

from cad_connector.machine_model import device_model
from cad_connector.machine_policy import machine_policy
from cad_connector.product import CONNECTOR_VERSION
from cad_connector.state_wire import ModelState, Pieces, PiecesMissing, PiecesWanted, StateAnswer
from cad_connector.wire import (
    WAIT_SECONDS,
    Call,
    Completed,
    EnrollRequest,
    EnrollResponse,
    Failed,
    ReportRequest,
    SyncRequest,
    SyncResponse,
)

ENROLL_PATH = "/api/cad/connector/enroll"
SYNC_PATH = "/api/cad/connector/sync"
REPORT_PATH = "/api/cad/connector/reports"
CALL_PATH = "/api/cad/connector/calls/{}/{}"
STATE_PATH = "/api/cad/connector/states"
MISSING_PATH, PIECES_PATH = f"{STATE_PATH}/missing", f"{STATE_PATH}/pieces"
LOCAL_HOSTS = ("localhost", "127.0.0.1", "::1")
SETTLED = (404, 409)
REQUEST_REFUSED = (400, 422)
MOST_PAUSE_SECONDS = 10.0
SHORT_SECONDS, FILE_SECONDS = 30.0, 600.0
NOT_THE_WORKSPACE = "Something on the way answered in place of the workspace."
CALL_ID = re.compile(r"^[0-9A-Za-z_-]{1,100}$")


class NotSecure(ValueError):
    pass


class Unauthorized(Exception):
    pass


class Unreachable(Exception):
    pass


class Rejected(Exception):
    def __init__(self, status: int) -> None:
        super().__init__(f"The workspace answered {status}.")
        self.status = status


def workspace_origin(address: str) -> str:
    parts = urlsplit(address if "://" in address else f"https://{address}")
    local = parts.hostname in LOCAL_HOSTS
    if not parts.hostname or parts.username or parts.password:
        raise NotSecure(f"{address} is not a workspace address.")
    if parts.scheme != "https" and not (parts.scheme == "http" and local):
        raise NotSecure("A workspace address starts with https://.")
    return f"{parts.scheme}://{parts.netloc}".lower()


def platform_name() -> str:
    return {"Windows": "windows", "Darwin": "macos"}.get(platform.system(), "linux")


@dataclass(frozen=True)
class Synced:
    response: SyncResponse
    call_seconds: float


class Workspace:
    def __init__(self, origin: str) -> None:
        self.origin = origin
        context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.http = httpx.AsyncClient(
            base_url=origin,
            verify=context,
            timeout=SHORT_SECONDS,
            follow_redirects=False,
            headers={"User-Agent": f"cad-connector/{CONNECTOR_VERSION}"},
        )

    async def close(self) -> None:
        await self.http.aclose()

    async def enroll(self, code: str) -> EnrollResponse:
        request = EnrollRequest(
            code=code,
            device_name=(socket.gethostname() or "computer")[:120],
            platform=platform_name(),
            device_model=device_model(),
            connector_version=CONNECTOR_VERSION,
            telemetry=machine_policy().telemetry,
        )
        response = await self._send("POST", ENROLL_PATH, None, json=request.model_dump(by_alias=True))
        return EnrollResponse.model_validate_json(response.content)

    async def leave(self, token: str) -> None:
        await self._send("DELETE", ENROLL_PATH, token)

    async def sync(self, token: str, request: SyncRequest) -> Synced:
        timeout = httpx.Timeout(SHORT_SECONDS, read=request.wait_seconds + WAIT_SECONDS)
        document = request.model_dump(by_alias=True)
        try:
            response = await self._send("POST", SYNC_PATH, token, json=document, timeout=timeout)
        except Rejected as error:
            if error.status in REQUEST_REFUSED:
                raise
            raise Unreachable(str(error)) from error
        if not _speaks_json(response):
            raise Unreachable(NOT_THE_WORKSPACE)
        synced = SyncResponse.model_validate_json(response.content)
        return Synced(synced, _seconds_left(synced.call, response.headers.get("date")) if synced.call else 0.0)

    async def send_report(self, token: str, report: ReportRequest) -> None:
        content = report.model_dump_json(by_alias=True).encode()
        await self._send("POST", REPORT_PATH, token, content=content, headers={"Content-Type": "application/json"})

    async def send_result(self, token: str, call_id: str, outcome: Completed | Failed) -> None:
        content = outcome.model_dump_json(by_alias=True).encode()
        headers = {"Content-Type": "application/json"}
        await self._settle(call_id, "result", token, content=content, headers=headers, timeout=SHORT_SECONDS)

    async def send_file(self, token: str, call_id: str, data: bytes) -> None:
        headers = {"Content-Type": "application/x-step"}
        await self._settle(call_id, "file", token, content=data, headers=headers, timeout=FILE_SECONDS)

    async def missing_pieces(self, token: str, wanted: PiecesWanted) -> list[str]:
        response = await self._send_state(MISSING_PATH, token, wanted)
        return PiecesMissing.model_validate_json(response.content).missing

    async def send_pieces(self, token: str, pieces: Pieces) -> None:
        await self._send_state(PIECES_PATH, token, pieces)

    async def send_state(self, token: str, state: ModelState) -> StateAnswer:
        return StateAnswer.model_validate_json((await self._send_state(STATE_PATH, token, state)).content)

    async def _send_state(self, path: str, token: str, document: PiecesWanted | Pieces | ModelState) -> httpx.Response:
        content = document.model_dump_json(by_alias=True).encode()
        headers = {"Content-Type": "application/json"}
        return await self._send("POST", path, token, content=content, headers=headers, timeout=FILE_SECONDS)

    async def _settle(self, call_id: str, part: str, token: str, **request) -> None:
        if not CALL_ID.match(call_id):
            raise Rejected(400)
        try:
            await self._send("POST", CALL_PATH.format(call_id, part), token, **request)
        except Rejected as error:
            if error.status not in SETTLED:
                raise

    async def _send(self, method: str, path: str, token: str | None, **request) -> httpx.Response:
        headers = request.pop("headers", {})
        if token is not None:
            headers["Authorization"] = f"Bearer {token}"
        try:
            response = await self.http.request(method, path, headers=headers, **request)
        except httpx.TransportError as error:
            raise Unreachable(f"The workspace cannot be reached ({type(error).__name__}).") from error
        if response.status_code == 401 and token is not None:
            if not _speaks_json(response):
                raise Unreachable(NOT_THE_WORKSPACE)
            raise Unauthorized
        if response.status_code == 429 or response.status_code >= 500:
            raise Unreachable(f"The workspace answered {response.status_code}.")
        if not response.is_success:
            raise Rejected(response.status_code)
        return response


def _speaks_json(response: httpx.Response) -> bool:
    return "json" in response.headers.get("content-type", "")


def _seconds_left(call: Call, date: str | None) -> float:
    now = parsedate_to_datetime(date) if date else datetime.now(UTC)
    return (call.deadline_at - now).total_seconds()


def backoff_seconds(failures: int, share: float) -> float:
    return min(MOST_PAUSE_SECONDS, 2.0 ** min(failures, 6)) * (0.5 + share / 2)

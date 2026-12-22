import json
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from uuid import uuid4

from cad_connector.wire import EnrollRequest, SyncRequest

CODE, TOKEN = "one-time-code", "token-" + "x" * 58
PERSON, OFFICE = "Anna Berger", "Berger Architekten"
CALL_PATH = re.compile(r"^/api/cad/connector/calls/([^/]+)/(result|file)$")


@dataclass
class PlacedCall:
    document: dict
    delivered: bool = False
    outcome: dict | None = None
    file: bytes | None = None
    file_type: str | None = None
    done: threading.Event = field(default_factory=threading.Event)


@dataclass
class SeenSync:
    at: float
    request: SyncRequest


class FakeWorkspace:
    def __init__(self, clock_shift: timedelta = timedelta()) -> None:
        self.codes = {CODE}
        self.tokens: set[str] = set()
        self.calls: list[PlacedCall] = []
        self.syncs: list[SeenSync] = []
        self.polls = 0
        self.requests: list[tuple[str, str]] = []
        self.faults: list[str] = []
        self.refusals: list[tuple[str, int]] = []
        self.bindings: list[dict] = []
        self.clock_shift = clock_shift
        self.before_delivery: Callable[[], None] = lambda: None
        self.before_file: Callable[[], object] = lambda: None
        self.changed = threading.Condition()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), type("Handler", (_Handler,), {"workspace": self}))
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()

    @property
    def port(self) -> int:
        return self.server.server_address[1]

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def now(self) -> datetime:
        return datetime.now(UTC) + self.clock_shift

    def place(
        self, kind: str, wanted: dict | None = None, seconds: float = 60, instance: str | None = None
    ) -> PlacedCall:
        instance = instance or self.instance().instance_id
        deadline = (self.now() + timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")
        document = {
            "id": str(uuid4()),
            "instanceId": instance,
            "kind": kind,
            "input": wanted or {},
            "deadlineAt": deadline,
        }
        call = PlacedCall(document)
        with self.changed:
            self.calls.append(call)
            self.changed.notify_all()
        return call

    def ask(self, kind: str, wanted: dict | None = None, **options: Any) -> dict:
        call = self.place(kind, wanted, **options)
        assert call.done.wait(90), f"{kind} was not answered"
        return call.outcome

    def result(self, kind: str, wanted: dict | None = None, **options: Any) -> dict:
        outcome = self.ask(kind, wanted, **options)
        assert outcome["outcome"] == "completed", outcome
        return outcome["result"]

    def error(self, kind: str, wanted: dict | None = None, **options: Any) -> dict:
        outcome = self.ask(kind, wanted, **options)
        assert outcome["outcome"] == "failed", outcome
        return outcome["error"]

    def wait_for(self, holds, seconds: float = 30) -> SeenSync:
        ends = time.monotonic() + seconds
        with self.changed:
            while True:
                if self.syncs and holds(self.syncs[-1].request):
                    return self.syncs[-1]
                left = ends - time.monotonic()
                assert left > 0, f"No such sync came; the last was {self.syncs[-1:] or 'none'}"
                self.changed.wait(left)

    def instance(self):
        return self.wait_for(lambda request: request.instances).request.instances[0]


class _Handler(BaseHTTPRequestHandler):
    workspace: FakeWorkspace
    protocol_version = "HTTP/1.1"

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self._route("POST", body)

    def do_DELETE(self) -> None:
        self._route("DELETE", b"")

    def _route(self, method: str, body: bytes) -> None:
        workspace = self.workspace
        workspace.requests.append((method, self.path))
        for at, (part, status) in enumerate(workspace.refusals):
            if part in self.path:
                del workspace.refusals[at]
                if status in (404, 409):
                    self._called().done.set()
                self._send(status, {"error": "made to fail"})
                return
        if method == "POST" and self.path.endswith("/enroll"):
            self._enroll(EnrollRequest.model_validate_json(body))
            return
        token = self.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in workspace.tokens:
            self._send(401, {"error": "unauthorized"})
        elif method == "DELETE":
            workspace.tokens.discard(token)
            self._send(200, {})
        elif self.path.endswith("/sync"):
            self._sync(SyncRequest.model_validate_json(body), token)
        else:
            self._settle(body)

    def _enroll(self, request: EnrollRequest) -> None:
        if request.code not in self.workspace.codes:
            self._send(410, {"error": "the code is spent"})
            return
        self.workspace.codes.discard(request.code)
        token = f"{TOKEN}{len(self.workspace.tokens)}"
        self.workspace.tokens.add(token)
        self._send(200, {"token": token, "personName": PERSON, "organizationName": OFFICE})

    def _sync(self, request: SyncRequest, token: str) -> None:
        workspace = self.workspace
        with workspace.changed:
            workspace.syncs.append(SeenSync(time.monotonic(), request))
            running = [one for one in workspace.calls if one.delivered and not one.done.is_set()]
            if not request.busy and any(one.document["id"] not in request.working_on for one in running):
                workspace.faults.append("a sync left out a call that was running")
            workspace.changed.notify_all()
            ends = time.monotonic() + request.wait_seconds
            call = self._next_call(request)
            mine = workspace.polls = workspace.polls + (not request.busy)
            while call is None and time.monotonic() < ends and token in workspace.tokens:
                workspace.changed.wait(min(0.5, max(0.0, ends - time.monotonic())))
                if workspace.polls != mine:
                    return
                call = self._next_call(request)
            if call is not None:
                call.delivered = True
        if token not in workspace.tokens:
            self._send(401, {"error": "unauthorized"})
            return
        if call is not None:
            workspace.before_delivery()
        self._send(200, {"call": call.document if call else None, "bindings": workspace.bindings})

    def _next_call(self, request: SyncRequest) -> PlacedCall | None:
        if request.busy:
            return None
        return next((one for one in self.workspace.calls if not one.delivered), None)

    def _called(self) -> PlacedCall | None:
        name = CALL_PATH.match(self.path)[1]
        return next((one for one in self.workspace.calls if one.document["id"] == name), None)

    def _settle(self, body: bytes) -> None:
        call = self._called()
        if call is None or call.done.is_set():
            self._send(404, {"error": "gone"})
            return
        if self.path.endswith("/file"):
            self.workspace.before_file()
            call.file, call.file_type = body, self.headers["Content-Type"]
            self._send(200, {})
            return
        call.outcome = json.loads(body)
        call.done.set()
        self._send(200, {})

    def _send(self, status: int, document: dict) -> None:
        body = json.dumps(document).encode()
        self.send_response_only(status)
        self.send_header("Date", format_datetime(self.workspace.now(), usegmt=True))
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self._headers_buffer.append(b"\r\n" + body)
        try:
            self.flush_headers()
        except ConnectionError:
            self.close_connection = True

    def log_message(self, format: str, *arguments: object) -> None:
        return

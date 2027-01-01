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

from cad_connector.state_wire import ModelState, Pieces, PiecesWanted, hash_of, state_hash
from cad_connector.wire import TAKES_CLASSIFICATIONS, TAKES_FILE_AGE, EnrollRequest, ReportRequest, SyncRequest

CODE, TOKEN = "one-time-code", "token-" + "x" * 58
PERSON, OFFICE = "Anna Berger", "Berger Architekten"
STATE_PATH = "/api/cad/connector/states"
CALL_PATH = re.compile(r"^/api/cad/connector/calls/([^/]+)/(result|file)$")
DOWNLOADS = "/downloads/"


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
        self.minted = 0
        self.calls: list[PlacedCall] = []
        self.syncs: list[SeenSync] = []
        self.reports: list[ReportRequest] = []
        self.enrolled: list[EnrollRequest] = []
        self.enroll_answer: str | None = None
        self.polls = 0
        self.requests: list[tuple[str, str]] = []
        self.faults: list[str] = []
        self.refusals: list[tuple[str, int]] = []
        self.answers_in_between: list[int] = []
        self.bindings: list[dict] = []
        self.clock_shift = clock_shift
        self.pieces: dict[str, dict] = {}
        self.states: list[dict] = []
        self.before_delivery: Callable[[], None] = lambda: None
        self.before_file: Callable[[], object] = lambda: None
        self.update: dict | None = None
        self.takes: list[str] | None = [TAKES_CLASSIFICATIONS, TAKES_FILE_AGE]
        self.downloads: dict[str, bytes] = {}
        self.fetched: list[tuple[str, str | None]] = []
        self.failing_downloads = 0
        self.cut_download_after: int | None = None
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

    def first_since(self, start: int, holds, seconds: float = 30) -> SeenSync:
        ends = time.monotonic() + seconds
        with self.changed:
            while True:
                seen = next((one for one in self.syncs[start:] if holds(one.request)), None)
                if seen is not None:
                    return seen
                left = ends - time.monotonic()
                assert left > 0, f"No such sync came since the {start}th; the last was {self.syncs[-1:] or 'none'}"
                self.changed.wait(left)

    def share(self, on: bool = True) -> None:
        key = self.instance().project_key
        with self.changed:
            self.bindings = [
                {"projectKey": key, "projectId": str(uuid4()), "projectName": "Lindengasse 12", "share": on}
            ]
            self.changed.notify_all()

    def wait_for_state(self, number: int = 1, seconds: float = 60) -> dict:
        with self.changed:
            assert self.changed.wait_for(lambda: len(self.states) >= number, seconds), (
                f"Only {len(self.states)} states came, with {len(self.pieces)} pieces"
            )
            return self.states[number - 1]

    def elements_of(self, state: dict) -> dict[str, dict]:
        return {guid: self.pieces[one] for guid, one in state["elements"].items()}

    def take_state(self, path: str, body: bytes) -> dict | None:
        with self.changed:
            if path.endswith("/missing"):
                wanted = PiecesWanted.model_validate_json(body)
                return {"missing": [one for one in wanted.hashes if one not in self.pieces]}
            if path.endswith("/pieces"):
                texts = Pieces.model_validate_json(body).pieces
                pieces = {hash_of(one): json.loads(one) for one in texts}
                if self.takes is None and any("classifications" in one for one in pieces.values()):
                    return None
                self.pieces |= pieces
                return {"kept": len(texts)}
            state = ModelState.model_validate_json(body)
            missing = sorted(set(state.elements.values()) - self.pieces.keys())
            if missing:
                return {"status": "missing", "missing": missing}
            self.states.append(state.model_dump(by_alias=True) | {"frame": json.loads(state.frame)})
            self.changed.notify_all()
            return {"status": "kept", "contentHash": state_hash(state.frame, state.elements)}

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

    def do_GET(self) -> None:
        workspace = self.workspace
        name = self.path.removeprefix(DOWNLOADS)
        wanted = self.headers.get("Range")
        workspace.fetched.append((name, wanted))
        data = workspace.downloads.get(name) if self.path.startswith(DOWNLOADS) else None
        if workspace.failing_downloads > 0:
            workspace.failing_downloads -= 1
            self._send_bytes(503, b"")
        elif data is None:
            self._send_bytes(404, b"")
        elif wanted and (start := int(wanted.removeprefix("bytes=").split("-")[0])) < len(data):
            self._send_bytes(206, data[start:], {"Content-Range": f"bytes {start}-{len(data) - 1}/{len(data)}"})
        else:
            cut, workspace.cut_download_after = workspace.cut_download_after, None
            self._send_bytes(200, data, sent=cut)

    def _send_bytes(
        self, status: int, body: bytes, headers: dict[str, str] | None = None, sent: int | None = None
    ) -> None:
        self.send_response_only(status)
        for name, value in {"Content-Length": str(len(body)), **(headers or {})}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body[:sent])
        if sent is not None:
            self.close_connection = True

    def _route(self, method: str, body: bytes) -> None:
        workspace = self.workspace
        workspace.requests.append((method, self.path))
        if self.path.endswith("/sync") and workspace.answers_in_between:
            self._send_text(workspace.answers_in_between.pop(0), "<html>Sign in to the Wi-Fi</html>", "text/html")
            return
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
        elif self.path.startswith(STATE_PATH):
            answer = workspace.take_state(self.path, body)
            self._send(400 if answer is None else 200, answer or {"error": "unrecognized key"})
        elif self.path.endswith("/sync"):
            self._sync(SyncRequest.model_validate_json(body), token)
        elif self.path.endswith("/reports"):
            with workspace.changed:
                workspace.reports.append(ReportRequest.model_validate_json(body))
                workspace.changed.notify_all()
            self._send(200, {})
        else:
            self._settle(body)

    def _enroll(self, request: EnrollRequest) -> None:
        if self.workspace.enroll_answer is not None:
            self._send_text(200, self.workspace.enroll_answer)
            return
        if request.code not in self.workspace.codes:
            self._send(401, {"error": "the code is spent"})
            return
        self.workspace.codes.discard(request.code)
        self.workspace.enrolled.append(request)
        token = f"{TOKEN}{self.workspace.minted}"
        self.workspace.minted += 1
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
            ends, bindings = time.monotonic() + request.wait_seconds, workspace.bindings
            call = self._next_call(request)
            mine = workspace.polls = workspace.polls + (not request.busy)
            while (
                call is None
                and time.monotonic() < ends
                and token in workspace.tokens
                and workspace.bindings is bindings
            ):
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
        answer = {"call": call.document if call else None, "bindings": workspace.bindings}
        if "update" in request.accepts:
            answer["update"] = workspace.update
        if "takes" in request.accepts and workspace.takes is not None:
            answer["takes"] = workspace.takes
        self._send(200, answer)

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
        self._send_text(status, json.dumps(document))

    def _send_text(self, status: int, text: str, kind: str = "application/json") -> None:
        body = text.encode()
        self.send_response_only(status)
        self.send_header("Date", format_datetime(self.workspace.now(), usegmt=True))
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self._headers_buffer.append(b"\r\n" + body)
        try:
            self.flush_headers()
        except ConnectionError:
            self.close_connection = True

    def log_message(self, format: str, *arguments: object) -> None:
        return

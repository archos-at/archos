from __future__ import annotations

import io
import json
import re
import threading
import urllib.parse
from dataclasses import dataclass
from dataclasses import field
from functools import cache
from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest

from agent import project_context
from agent.common import file_service
from agent.common import files_contract
from agent.common import files_grant

CONTRACT = Path(__file__).resolve().parents[5] / "apps" / "files" / "openapi.json"
TOKEN = "stand-in-token"
GRANT = "stand-in-grant"
ORGANISATION = "org_stand_in"
FILE_ID = "0198a2f4-7c1e-7d3a-9b55-0c2f4e6a8b10"


def jpeg(width: int = 64, height: int = 48) -> bytes:
    from PIL import Image

    held = io.BytesIO()
    Image.new("RGB", (width, height), "white").save(held, format="JPEG")
    return held.getvalue()


JPEG = jpeg()


@dataclass(frozen=True)
class Route:
    method: str
    template: str
    pattern: re.Pattern[str]
    query: frozenset[str]

    @property
    def name(self) -> str:
        return f"{self.method} {self.template}"


@cache
def contract_routes() -> tuple[Route, ...]:
    paths = json.loads(CONTRACT.read_text(encoding="utf-8"))["paths"]
    routes = []
    for template, methods in paths.items():
        pattern = re.compile("^" + re.sub(r"\{[^/]+\}", "([^/]+)", template) + "$")
        for method, described in methods.items():
            query = frozenset(p["name"] for p in described.get("parameters", ()) if p["in"] == "query")
            routes.append(Route(method.upper(), template, pattern, query))
    return tuple(routes)


def route_of(method: str, path: str, query: dict[str, str]) -> Route | None:
    for route in contract_routes():
        if route.method == method and route.pattern.match(path) and set(query) <= route.query:
            return route
    return None


@dataclass(frozen=True)
class Asked:
    route: str
    path: str
    query: dict[str, str]
    headers: dict[str, str]
    sent: int = 0
    connection: int = 0


@dataclass
class Held:
    data: bytes = b""
    media: str = file_service.PDF_MEDIA
    pages: list[dict[str, Any]] | None = None
    pdf: bytes | None = None
    pictures: dict[int, bytes] = field(default_factory=dict)
    words: dict[int, dict[str, Any]] = field(default_factory=dict)
    states_no_length: bool = False
    stated_size: int | None = None
    organisation: str | None = None
    sha256: str = "0" * 64
    ignores_range: bool = False


def page(
    number: int, text: str, *, kind: str | None = None, transcript: str | None = None, depicted: str | None = None
) -> dict[str, Any]:
    read = None
    if kind or transcript or depicted:
        reading = "transcribe" if transcript else "describe" if depicted else "none"
        read = {
            "page": number,
            "title_block": {},
            "transcript": transcript,
            "depiction": {"words": depicted, "regions": []} if depicted else None,
            "look": {"kind": kind, "needs_looking": 0.0, "settled_by": "rule", "reading": reading} if kind else None,
            "versions": {"look": 0, "transcript": 0, "depiction": 0},
        }
    served = {"number": number, "width": 595.0, "height": 842.0, "text": text, "read": read}
    return files_contract.PageText.model_validate(served).model_dump(mode="json")


def word(text: str, x: float, y: float, *, size: float = 10.0, turn: int = 0) -> dict[str, Any]:
    return {"text": text, "x": x, "y": y, "size": size, "turn": turn}


def words(
    *placed: dict[str, Any], width: float = 2384.0, height: float = 1684.0, unit: float = 1.0, widened: bool = False
) -> dict[str, Any]:
    return {
        "width": width,
        "height": height,
        "unit": unit,
        "printed": len(placed),
        "widened": widened,
        "words": list(placed),
    }


@dataclass
class StandIn:
    url: str
    files: dict[str, Held] = field(default_factory=dict)
    waiting: set[str] = field(default_factory=set)
    asked: list[Asked] = field(default_factory=list)
    off_contract: list[str] = field(default_factory=list)
    down: bool = False

    def hold(self, file_id: str = FILE_ID, **held: Any) -> Held:
        self.files[file_id] = Held(**held)
        return self.files[file_id]

    @property
    def routes(self) -> list[str]:
        return [asked.route for asked in self.asked]

    def asked_of(self, route: str) -> list[Asked]:
        return [asked for asked in self.asked if asked.route == route]

    @property
    def reads(self) -> int:
        return len(self.asked_of("GET /v1/files/{id}/bytes"))

    @property
    def sent(self) -> int:
        return sum(asked.sent for asked in self.asked)

    @property
    def connections(self) -> int:
        return len({asked.connection for asked in self.asked})


@dataclass(frozen=True)
class Answer:
    status: int
    media: str
    body: bytes
    length: bool | int | None = False
    headers: dict[str, str] = field(default_factory=dict)


def _refused(status: int, error: str, headers: dict[str, str] | None = None) -> Answer:
    body = json.dumps({"error": error, "message": error}).encode("utf-8")
    return Answer(status, "application/json", body, headers=headers or {})


def asked_range(header: str, size: int) -> tuple[int, int] | None:
    first, _, last = header.strip().removeprefix("bytes=").partition("-")
    if not first:
        tail = int(last)
        return (max(size - tail, 0), size - 1) if tail > 0 and size > 0 else None
    start, end = int(first), min(int(last), size - 1) if last else size - 1
    return (start, end) if start < size and start <= end else None


def _bytes(held: Held, query: dict[str, str], headers: dict[str, str]) -> Answer:
    if query.get("form") == "pdf":
        pdf = held.data if held.media == file_service.PDF_MEDIA else held.pdf
        if pdf is None:
            return _refused(404, "no_such_form")
        return Answer(200, file_service.PDF_MEDIA, pdf)
    if "range" not in headers or held.ignores_range:
        return Answer(200, held.media, held.data, held.states_no_length or held.stated_size, {"Accept-Ranges": "bytes"})
    size = len(held.data)
    part = asked_range(headers["range"], size)
    if part is None:
        return _refused(416, "bad_request", {"Content-Range": f"bytes */{size}"})
    first, last = part
    described = {"Accept-Ranges": "bytes", "Content-Range": f"bytes {first}-{last}/{size}"}
    return Answer(206, held.media, held.data[first : last + 1], headers=described)


def _answer(stand_in: StandIn, route: Route, path: str, query: dict[str, str], headers: dict[str, str]) -> Answer:
    if route.template == "/v1/adoptable":
        if query["key"] not in stand_in.waiting:
            return _refused(404, "no_such_file")
        return Answer(204, "application/json", b"")
    parts = path.split("/")
    held = stand_in.files.get(parts[3])
    if held is None or held.organisation not in (None, headers.get(file_service.ORGANISATION_HEADER)):
        return _refused(404, "no_such_file")
    if route.template == "/v1/files/{id}":
        described = {
            "id": parts[3],
            "home": "project_p1",
            "media": held.media,
            "size": held.stated_size or len(held.data),
            "sha256": held.sha256,
            "created": "2026-12-08T09:00:00Z",
            "pages": None if held.pages is None else len(held.pages),
        }
        return Answer(200, "application/json", json.dumps(described).encode("utf-8"))
    if route.template == "/v1/files/{id}/bytes":
        return _bytes(held, query, headers)
    if route.template == "/v1/files/{id}/pages":
        start, limit = int(query.get("from", "1")), int(query.get("limit", str(file_service.PAGES_AT_ONCE)))
        served = [one for one in held.pages or () if one["number"] >= start][:limit]
        count = None if held.pages is None else len(held.pages)
        return Answer(200, "application/json", json.dumps({"count": count, "pages": served}).encode("utf-8"))
    if route.template == "/v1/files/{id}/pages/{number}/picture":
        picture = held.pictures.get(int(parts[5]))
        return Answer(200, "image/jpeg", picture) if picture is not None else _refused(404, "no_such_form")
    if route.template == "/v1/files/{id}/pages/{number}/words":
        read = held.words.get(int(parts[5]))
        if read is None:
            return _refused(404, "no_such_form")
        return Answer(200, "application/json", json.dumps(_within(read, query)).encode("utf-8"))
    raise AssertionError(f"the stand-in serves no {route.template}; add it before a test asks for it")


def _within(read: dict[str, Any], query: dict[str, str]) -> dict[str, Any]:
    if "x" not in query:
        return read
    x, y, width, height = (float(query[name]) for name in ("x", "y", "width", "height"))
    inside = [
        one
        for one in read["words"]
        if x <= one["x"] / read["width"] <= x + width and y <= one["y"] / read["height"] <= y + height
    ]
    return {**read, "words": inside}


def _admitted(headers: dict[str, str]) -> bool:
    if file_service.AUTHORIZATION_HEADER in headers:
        return headers[file_service.AUTHORIZATION_HEADER] == f"Bearer {GRANT}"
    return headers.get(file_service.TOKEN_HEADER) == TOKEN and bool(headers.get(file_service.ORGANISATION_HEADER))


class _Handler(BaseHTTPRequestHandler):
    stand_in: StandIn
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - the base class's name
        return

    def do_GET(self) -> None:  # noqa: N802 - the base class's name
        stand_in = self.stand_in
        split = urllib.parse.urlsplit(self.path)
        query = dict(urllib.parse.parse_qsl(split.query))
        route = route_of("GET", split.path, query)
        headers = {name.lower(): value for name, value in self.headers.items()}
        if route is None:
            stand_in.off_contract.append(self.path)
            answer = _refused(404, "no_such_route")
        elif stand_in.down:
            answer = _refused(503, "unavailable")
        elif not _admitted(headers):
            answer = _refused(401, "not_allowed")
        else:
            answer = _answer(stand_in, route, split.path, query, headers)
        if route is not None:
            connection = self.client_address[1]
            stand_in.asked.append(Asked(route.name, split.path, query, headers, len(answer.body), connection))
        self.send_response(answer.status)
        self.send_header("Content-Type", answer.media)
        for name, value in answer.headers.items():
            self.send_header(name, value)
        if answer.length is not True:
            self.send_header("Content-Length", str(answer.length or len(answer.body)))
        if answer.length is True or (answer.length or len(answer.body)) != len(answer.body):
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(answer.body)


@cache
def _server() -> tuple[ThreadingHTTPServer, type[_Handler]]:
    handler = type("Handler", (_Handler,), {})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    return server, handler


def stand_in_file_service(monkeypatch: pytest.MonkeyPatch) -> StandIn:
    server, handler = _server()
    stand_in = StandIn(url=f"http://127.0.0.1:{server.server_address[1]}")
    handler.stand_in = stand_in
    monkeypatch.setenv(file_service.URL_ENV, stand_in.url)
    monkeypatch.setenv(file_service.TOKEN_ENV, TOKEN)
    monkeypatch.setattr(files_grant, "granted", lambda organization_id: None)
    monkeypatch.setattr(project_context, "get_organization_id_from_context", lambda: ORGANISATION)
    return stand_in


def bound_stand_in() -> StandIn:
    return _server()[1].stand_in

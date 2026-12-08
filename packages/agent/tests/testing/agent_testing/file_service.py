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
from agent.common import bff_http
from agent.common import file_service

CONTRACT = Path(__file__).resolve().parents[5] / "apps" / "files" / "openapi.json"
TOKEN = "stand-in-token"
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


@dataclass
class Held:
    data: bytes = b""
    media: str = file_service.PDF_MEDIA
    pages: list[dict[str, Any]] | None = None
    pdf: bytes | None = None
    pictures: dict[int, bytes] = field(default_factory=dict)
    states_no_length: bool = False
    stated_size: int | None = None


def page(number: int, text: str, read: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"number": number, "width": 595.0, "height": 842.0, "text": text, "read": read}


@dataclass
class StandIn:
    url: str
    files: dict[str, Held] = field(default_factory=dict)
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


def _refused(status: int, error: str) -> tuple[int, str, bytes, bool | int | None]:
    return status, "application/json", json.dumps({"error": error, "message": error}).encode("utf-8"), False


def _answer(
    stand_in: StandIn, route: Route, path: str, query: dict[str, str]
) -> tuple[int, str, bytes, bool | int | None]:
    parts = path.split("/")
    held = stand_in.files.get(parts[3])
    if held is None:
        return _refused(404, "no_such_file")
    if route.template == "/v1/files/{id}":
        described = {
            "id": parts[3],
            "home": "project_p1",
            "media": held.media,
            "size": len(held.data),
            "sha256": "0" * 64,
            "created": "2026-12-08T09:00:00Z",
            "pages": None if held.pages is None else len(held.pages),
        }
        return 200, "application/json", json.dumps(described).encode("utf-8"), False
    if route.template == "/v1/files/{id}/bytes":
        if query.get("form") != "pdf":
            return 200, held.media, held.data, held.states_no_length or held.stated_size
        pdf = held.data if held.media == file_service.PDF_MEDIA else held.pdf
        if pdf is None:
            return _refused(404, "no_such_form")
        return 200, file_service.PDF_MEDIA, pdf, False
    if route.template == "/v1/files/{id}/pages":
        start, limit = int(query.get("from", "1")), int(query.get("limit", str(file_service.PAGES_AT_ONCE)))
        served = [one for one in held.pages or () if one["number"] >= start][:limit]
        return 200, "application/json", json.dumps({"pages": served}).encode("utf-8"), False
    if route.template == "/v1/files/{id}/pages/{number}/picture":
        picture = held.pictures.get(int(parts[5]))
        return (200, "image/jpeg", picture, False) if picture is not None else _refused(404, "no_such_file")
    return _refused(501, "not_built")


class _Handler(BaseHTTPRequestHandler):
    stand_in: StandIn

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
            status, media, body, length = _refused(404, "no_such_route")
        elif stand_in.down:
            status, media, body, length = _refused(503, "unavailable")
        elif headers.get(file_service.TOKEN_HEADER) != TOKEN or not headers.get(file_service.ORGANISATION_HEADER):
            status, media, body, length = _refused(401, "not_allowed")
        else:
            status, media, body, length = _answer(stand_in, route, split.path, query)
        if route is not None:
            stand_in.asked.append(Asked(route.name, split.path, query, headers))
        self.send_response(status)
        self.send_header("Content-Type", media)
        if length is True:
            self.send_header("Connection", "close")
        else:
            self.send_header("Content-Length", str(length or len(body)))
        self.end_headers()
        self.wfile.write(body)


@cache
def _server() -> tuple[ThreadingHTTPServer, type[_Handler]]:
    handler = type("Handler", (_Handler,), {})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, handler


def stand_in_file_service(monkeypatch: pytest.MonkeyPatch) -> StandIn:
    server, handler = _server()
    stand_in = StandIn(url=f"http://127.0.0.1:{server.server_address[1]}")
    handler.stand_in = stand_in
    monkeypatch.setenv(file_service.URL_ENV, stand_in.url)
    monkeypatch.setenv(bff_http.INTERNAL_TOKEN_ENV, TOKEN)
    monkeypatch.setattr(project_context, "get_organization_id_from_context", lambda: ORGANISATION)
    return stand_in


def bound_stand_in() -> StandIn:
    return _server()[1].stand_in

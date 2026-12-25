from __future__ import annotations

import io
import json
import runpy
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs
from urllib.parse import urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "maintenance" / "files_read_again.py"
ROUTE = "/api/internal/maintenance/read-again"
TOKEN = "read-again-test-token"  # pragma: allowlist secret
FAILED = "aaaaaaaa-0000-4000-8000-000000000001"
HELD = "aaaaaaaa-0000-4000-8000-000000000002"
UNKNOWN = "aaaaaaaa-0000-4000-8000-000000000003"


class _Bff(BaseHTTPRequestHandler):
    calls: list[tuple[bool, list[str]]] = []
    known: dict[str, dict] = {}
    broken = False

    def do_POST(self) -> None:  # noqa: N802 - the http.server hook
        url = urlsplit(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
        if url.path != ROUTE or self.headers.get("X-Internal-Token") != TOKEN:
            self.send_error(404 if url.path != ROUTE else 401)
            return
        if self.broken:
            self.send_error(503)
            return
        applied = parse_qs(url.query).get("check") != ["1"]
        type(self).calls.append((applied, body["documents"]))
        documents = [self._answer(id_, applied) for id_ in body["documents"]]
        payload = json.dumps({"applied": applied, "documents": documents}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _answer(self, id_: str, applied: bool) -> dict:
        known = self.known.get(id_)
        if known is None:
            return {"id": id_, "outcome": "not_found"}
        if known.get("reason"):
            return {"id": id_, "organizationId": "org-1", "outcome": "skipped", **known}
        return {"id": id_, "organizationId": "org-1", "outcome": "declared" if applied else "would_declare", **known}

    def log_message(self, *_args) -> None:
        return


@pytest.fixture
def bff(monkeypatch) -> Iterator[type[_Bff]]:
    _Bff.calls = []
    _Bff.known = {FAILED: {"status": "failed"}, HELD: {"status": "quarantined", "reason": "quarantined"}}
    _Bff.broken = False
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Bff)
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
    thread.start()
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    yield _Bff
    server.shutdown()
    server.server_close()


def _main():
    return runpy.run_path(str(SCRIPT), run_name="operator_script")["main"]


def _lines(out: str) -> list[dict]:
    return [json.loads(line) for line in out.splitlines() if line.startswith("{")]


def test_it_only_checks_unless_told_to_apply_and_answers_per_document(bff, capsys):
    main = _main()

    assert main([FAILED]) == 0
    assert main([FAILED, "--apply"]) == 0

    assert bff.calls == [(False, [FAILED]), (True, [FAILED])]
    outcomes = [
        (line["mode"], line["outcome"])
        for line in _lines(capsys.readouterr().out)
        if line["event"] == "read_again.document"
    ]
    assert outcomes == [("check", "would_declare"), ("apply", "declared")]


def test_a_skipped_or_unknown_document_is_told_and_fails_the_run(bff, capsys):
    assert _main()([FAILED, HELD, UNKNOWN, FAILED]) == 1

    lines = _lines(capsys.readouterr().out)
    assert [
        (line["id"], line["outcome"], line.get("reason")) for line in lines if line["event"] == "read_again.document"
    ] == [
        (FAILED, "would_declare", None),
        (HELD, "skipped", "quarantined"),
        (UNKNOWN, "not_found", None),
    ]
    assert lines[-1] == {
        "event": "read_again.done",
        "mode": "check",
        "named": 3,
        "would_declare": 1,
        "skipped": 1,
        "not_found": 1,
    }


def test_it_reads_the_ids_from_stdin_and_asks_in_calls_the_route_takes(bff, monkeypatch, capsys):
    many = [f"bbbbbbbb-0000-4000-8000-{n:012d}" for n in range(101)]
    bff.known.update({id_: {"status": "failed"} for id_ in many})
    monkeypatch.setattr("sys.stdin", io.StringIO("\n".join(many[:60]) + "\n" + ",".join(many[60:]) + "\n"))

    assert _main()(["--apply"]) == 0

    assert [(applied, len(ids)) for applied, ids in bff.calls] == [(True, 100), (True, 1)]
    assert [id_ for _, ids in bff.calls for id_ in ids] == many


def test_it_asks_nothing_for_a_name_that_is_no_document_id(bff, capsys):
    assert _main()([FAILED, "plan.pdf"]) == 2

    assert bff.calls == []
    assert _lines(capsys.readouterr().out) == [
        {"event": "read_again.refused", "reason": "not a document id", "named": ["plan.pdf"]}
    ]


def test_a_refused_call_fails_the_run_and_says_how_far_it_came(bff, capsys):
    bff.broken = True

    assert _main()([FAILED, "--apply"]) == 2

    assert _lines(capsys.readouterr().out)[-1]["event"] == "read_again.failed"

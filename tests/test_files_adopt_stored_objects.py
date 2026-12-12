from __future__ import annotations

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

from agent import corpus_store
from agent import oib_sync
from agent.common import file_service
from agent.common.files_contract import RefusalCode
from tests.corpus_fakes import install

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "apps" / "workspace" / "backfills" / "files-adopt-stored-objects" / "backfill.json"
ROUTE = "/api/internal/maintenance/adopt-stored-objects"
TOKEN = "adopt-test-token"  # pragma: allowlist secret
STORES = ("documents.storage_key", "inbound_mails.raw_storage_key")


class _Bff(BaseHTTPRequestHandler):
    left: dict[str, int] = {}
    gone: dict[str, int] = {}
    probes: list[tuple[str, str | None]] = []
    rounds = 0

    def _answer(self, answer: dict) -> None:
        body = json.dumps(answer).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _probe(self, store: str, after: str | None) -> None:
        type(self).probes.append((store, after))
        page = 0 if after is None else int(after)
        gone = self.gone.get(store, 0)
        counted = min(1, max(gone - page, 0))
        last = page + 1 >= max(self.left.get(store, 0), gone)
        after = None if last else str(page + 1)
        self._answer({"probe": {"store": store, "probed": 1, "gone": counted, "failed": 0, "after": after}})

    def _counts(self, moving: bool) -> None:
        url = urlsplit(self.path)
        if url.path != ROUTE or self.headers.get("X-Internal-Token") != TOKEN:
            self.send_error(404 if url.path != ROUTE else 401)
            return
        asked = parse_qs(url.query)
        if not moving and "store" in asked:
            self._probe(asked["store"][0], asked.get("after", [None])[0])
            return
        stores = []
        for store, before in self.left.items():
            moved = min(before, 1) if moving else 0
            self.left[store] = before - moved
            stores.append(
                {
                    "store": store,
                    "before": before,
                    "moved": moved,
                    "gone": 0,
                    "erased": 0,
                    "failed": 0,
                    "after": before - moved,
                }
            )
        if moving:
            type(self).rounds += 1
        self._answer({"stores": stores})

    def do_GET(self) -> None:  # noqa: N802 - the http.server hook
        self._counts(moving=False)

    def do_POST(self) -> None:  # noqa: N802 - the http.server hook
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self._counts(moving=True)

    def log_message(self, *_args) -> None:
        return


@pytest.fixture
def bff(monkeypatch) -> Iterator[type[_Bff]]:
    _Bff.left = {STORES[0]: 2, STORES[1]: 1}
    _Bff.gone = {}
    _Bff.probes = []
    _Bff.rounds = 0
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Bff)
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
    thread.start()
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    yield _Bff
    server.shutdown()
    server.server_close()


class _Service:
    def __init__(self) -> None:
        self.objects: set[str] = set()
        self.files: set[str] = set()
        self.adopted: list[tuple[str, str, str, str, str]] = []

    def stored_file(self, organization_id: str, file_id: str, *, timeout: float):
        if file_id not in self.files:
            raise file_service.FileServiceRefusedError("no such file", status=404, code=RefusalCode.no_such_file)
        return object()

    def object_waits(self, organization_id: str, key: str) -> bool:
        return key in self.objects

    def adopt_object(self, organization_id: str, file_id: str, home: str, key: str, *, media: str) -> bool:
        self.adopted.append((organization_id, file_id, home, key, media))
        if file_id in self.files:
            return True
        if key not in self.objects:
            return False
        self.objects.discard(key)
        self.files.add(file_id)
        return True


@pytest.fixture
def service(monkeypatch, tmp_path) -> _Service:
    install(monkeypatch, tmp_path)
    stand_in = _Service()
    monkeypatch.setattr(file_service, "stored_file", stand_in.stored_file)
    monkeypatch.setattr(file_service, "adopt_object", stand_in.adopt_object)
    monkeypatch.setattr(file_service, "object_waits", stand_in.object_waits)
    return stand_in


def _command() -> list[str]:
    entry = json.loads(MANIFEST.read_text(encoding="utf-8"))
    assert (entry["kind"], entry["phase"]) == ("backend", "after-switch"), "the move asks the release's BFF route"
    return entry["command"]


def _main():
    interpreter, script, *_ = _command()
    assert interpreter == "python" and script.startswith("/app/")
    return runpy.run_path(str(ROOT / script.removeprefix("/app/")), run_name="registered_backfill")["main"]


def _deploy(main) -> list[int]:
    codes = []
    for extra in ([], ["--apply"], ["--check"]):
        codes.append(main(extra))
        if codes[-1]:
            break
    return codes


def _counts(out: str, mode: str) -> dict[str, dict]:
    lines = [json.loads(line) for line in out.splitlines() if line.startswith("{")]
    return {line["store"]: line for line in lines if line["event"] == "backfill.count" and line["mode"] == mode}


def test_a_deploy_moves_every_row_and_the_base_corpus_and_the_next_one_finds_nothing(bff, service, capsys):
    corpus_store.record("oib-rl_1.pdf", "a" * 64, 5)
    file_id = corpus_store.get_file("oib-rl_1.pdf").file_id
    service.objects.add("base-corpus/oib-rl_1.pdf")
    main = _main()

    assert _deploy(main) == [0, 0, 0], "dry run, apply, check"
    first = capsys.readouterr().out
    assert _deploy(main) == [0, 0, 0], "a second deploy"
    second = capsys.readouterr().out

    applied = _counts(first, "apply")
    assert {store: (line["before"], line["moved"], line["after"]) for store, line in applied.items()} == {
        STORES[0]: (2, 2, 0),
        STORES[1]: (1, 1, 0),
        "base corpus (oib_corpus_files)": (1, 1, 0),
    }
    assert service.adopted == [
        (corpus_store.PLATFORM_ORGANIZATION, file_id, oib_sync.HOME, "base-corpus/oib-rl_1.pdf", oib_sync.MEDIA)
    ]
    assert all(line["before"] == 0 and line["moved"] == 0 for line in _counts(second, "apply").values())


def test_the_dry_run_counts_per_store_the_objects_that_are_gone_and_moves_nothing(bff, service, capsys):
    bff.gone = {STORES[0]: 2}
    corpus_store.record("oib-rl_3.pdf", "c" * 64, 5)

    assert _main()([]) == 0

    counted = _counts(capsys.readouterr().out, "dry-run")
    assert {store: (line["before"], line["gone"], line["after"]) for store, line in counted.items()} == {
        STORES[0]: (2, 2, 2),
        STORES[1]: (1, 0, 1),
        "base corpus (oib_corpus_files)": (1, 1, 1),
    }
    assert bff.probes == [(STORES[0], None), (STORES[0], "1"), (STORES[1], None)], "each store page by page"
    assert bff.rounds == 0 and service.adopted == []


def test_the_check_fails_while_a_row_still_names_an_old_key(bff, service):
    assert _main()(["--check"]) == 1


def test_a_corpus_file_whose_object_is_gone_keeps_the_deploy_red(bff, service, capsys):
    corpus_store.record("oib-rl_2.pdf", "b" * 64, 5)

    assert _main()(["--apply"]) == 1
    corpus = _counts(capsys.readouterr().out, "apply")["base corpus (oib_corpus_files)"]
    assert (corpus["gone"], corpus["after"]) == (1, 1)


def test_rounds_stop_when_a_round_moves_nothing(bff, service, capsys):
    bff.left = {STORES[0]: 0}

    assert _main()(["--apply"]) == 0
    assert bff.rounds == 1


def test_a_bff_that_refuses_stops_the_backfill(bff, service, monkeypatch, capsys):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "not-the-token")

    assert _main()([]) == 2
    assert '"event":"backfill.failed"' in capsys.readouterr().out

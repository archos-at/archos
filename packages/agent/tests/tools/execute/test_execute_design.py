from __future__ import annotations

import base64
import json
from typing import Any

import httpx
import pytest
from agent_testing.code_run import run_report
from langgraph.store.memory import InMemoryStore

from agent.common import bff_http
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.execute import design
from agent.tools.execute import run
from agent.tools.execute import runner_client
from agent.tools.execute import trace

CONVERSATION = "conv-exec-design"
RUNNER = "http://code-runner:8080"
ENVELOPE = {bff_http.REQUEST_CONTEXT_HEADER: "envelope", bff_http.REQUEST_CONTEXT_SIGNATURE_HEADER: "signature"}
REVISION = "3f2a9c0d" + "1" * 56
FOLDER = {
    "manifest.json": b'{"name": "brand default", "locale": "de-AT"}',
    "README.md": b"# Rules\n",
    "fonts/Face-Regular.ttf": b"\x00\x01\x00\x00face",
}


class _Context:
    def __init__(self, conversation_id: str | None) -> None:
        self.metadata = type("M", (), {"headers": {}})()
        self.conversation_id = conversation_id


class _Bff:
    def __init__(self, revision: str = REVISION) -> None:
        self.revision = revision
        self.calls: list[dict[str, Any]] = []
        self.refusal: bff_http.BffError | None = None

    def __call__(self, path: str, *, timeout: float, query: Any = None, headers: Any = None, **_: Any) -> Any:
        self.calls.append({"path": path, "query": dict(query or {}), "headers": dict(headers or {})})
        if self.refusal is not None:
            raise self.refusal
        if (headers or {}).get("If-None-Match") == f'"{self.revision}"':
            raise bff_http.BffRefusedError("not modified", status=304, body={})
        files = [{"path": path, "base64": base64.b64encode(body).decode("ascii")} for path, body in FOLDER.items()]
        return {"name": "brand default", "scope": "platform", "revision": self.revision, "files": files}


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def _backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=memory, conversation_id=conversation_id)

    monkeypatch.setattr(run, "get_draft_backend", _backend)
    return memory


@pytest.fixture(autouse=True)
def _conversation(monkeypatch: pytest.MonkeyPatch) -> None:
    from nat.plugin_api import Context

    monkeypatch.setattr(Context, "get", staticmethod(lambda: _Context(CONVERSATION)))
    monkeypatch.setattr(run, "_headers", lambda: dict(ENVELOPE))


@pytest.fixture
def bff(monkeypatch: pytest.MonkeyPatch) -> _Bff:
    fake = _Bff()
    monkeypatch.setattr(bff_http, "get_json", fake)
    return fake


def _runner(monkeypatch: pytest.MonkeyPatch, answer: dict, seen: list[dict]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(200, json=answer)

    real = httpx.AsyncClient
    monkeypatch.setattr(
        runner_client.httpx, "AsyncClient", lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs)
    )


def _ok(files: dict[str, bytes] | None = None, deleted: list[str] | None = None) -> dict[str, Any]:
    return {
        "status": "ok",
        "value": None,
        "stdout": "",
        "stderr": "",
        "files": [
            {"path": path, "base64": base64.b64encode(data).decode("ascii"), "size": len(data)}
            for path, data in (files or {}).items()
        ],
        "durationMs": 7,
        "deleted": deleted or [],
    }


def _sent(body: dict) -> dict[str, bytes]:
    return {entry["path"]: base64.b64decode(entry["base64"]) for entry in body["files"]}


class TestEveryRunGetsTheDesignSystem:
    async def test_every_file_goes_in_under_workspace_design_and_the_report_names_it(
        self, store, monkeypatch, bff
    ) -> None:
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run_report(RUNNER, "export default () => 1")

        assert {path: body for path, body in _sent(seen[0]).items() if path.startswith("/workspace/design/")} == {
            f"/workspace/design/{path}": body for path, body in FOLDER.items()
        }
        assert "design system in the run: brand default (r 3f2a9c0d) at /workspace/design/" in answer
        assert bff.calls[0]["path"] == "/api/internal/design-system"
        assert bff.calls[0]["query"] == {"conversation_id": CONVERSATION}
        assert bff.calls[0]["headers"] == ENVELOPE

    async def test_the_span_names_the_scope_name_and_revision(self, store, monkeypatch, bff) -> None:
        spans: list[dict[str, Any]] = []
        monkeypatch.setattr(trace, "emit_step_span", lambda step, body_in, body_out, **_: spans.append(body_in))
        _runner(monkeypatch, _ok(), [])

        await run_report(RUNNER, "export default () => 1")

        assert spans[0]["design_system"] == {"scope": "platform", "name": "brand default", "revision": REVISION}


class TestCachedByRevision:
    async def test_a_later_run_asks_with_the_revision_it_holds_and_takes_the_folder_from_the_cache(
        self, store, monkeypatch, bff
    ) -> None:
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        await run_report(RUNNER, "export default () => 1")
        await run_report(RUNNER, "export default () => 2")

        assert bff.calls[1]["headers"]["If-None-Match"] == f'"{REVISION}"'
        assert _sent(seen[1]) == _sent(seen[0])

    async def test_a_new_revision_replaces_the_folder(self, store, monkeypatch, bff) -> None:
        _runner(monkeypatch, _ok(), [])
        await run_report(RUNNER, "export default () => 1")
        bff.revision = "a" * 64

        answer = await run_report(RUNNER, "export default () => 2")

        assert "(r aaaaaaaa)" in answer

    def test_two_offices_on_one_system_with_two_locales_never_share_a_cache_entry(self, monkeypatch) -> None:
        locales = {"conv-vienna": ("de-AT", "a" * 64), "conv-zurich": ("de-CH", "b" * 64)}

        def answer(path: str, *, query: Any, headers: Any, **_: Any) -> Any:
            locale, revision = locales[query["conversation_id"]]
            if headers.get("If-None-Match") == f'"{revision}"':
                raise bff_http.BffRefusedError("not modified", status=304, body={})
            manifest = base64.b64encode(json.dumps({"locale": locale}).encode()).decode("ascii")
            return {
                "name": "brand default",
                "scope": "platform",
                "revision": revision,
                "files": [{"path": "manifest.json", "base64": manifest}],
            }

        monkeypatch.setattr(bff_http, "get_json", answer)

        for _ in range(2):
            vienna = design.fetch_design_system("conv-vienna", ENVELOPE)
            zurich = design.fetch_design_system("conv-zurich", ENVELOPE)
            assert (vienna.revision, zurich.revision) == ("a" * 64, "b" * 64)
            assert json.loads(vienna.files["manifest.json"])["locale"] == "de-AT"
            assert json.loads(zurich.files["manifest.json"])["locale"] == "de-CH"


class TestTheFolderIsReadOnly:
    async def test_what_a_run_writes_or_deletes_there_is_dropped_and_named(self, store, monkeypatch, bff) -> None:
        changed = {"/workspace/design/README.md": b"mine", "/workspace/design/new.css": b"x"}
        _runner(monkeypatch, _ok(changed, deleted=["/workspace/design/fonts/Face-Regular.ttf"]), [])

        answer = await run_report(RUNNER, "export default () => 1")

        assert store.search(draft_namespace(CONVERSATION)) == []
        assert "files written: none" in answer
        assert "not kept: 3 change(s) under /workspace/design/ were dropped: the design system is read-only" in answer
        assert "removed from the working directory" not in answer

    async def test_a_draft_under_design_never_maps_into_the_folder(self, store, monkeypatch, bff) -> None:
        backend = DraftBackend(store=store, conversation_id=CONVERSATION)
        assert (await backend.awrite(f"{DRAFT_ROOT}design/README.md", "mine")).error is None
        seen: list[dict] = []
        _runner(monkeypatch, _ok(deleted=["/workspace/design/README.md"]), seen)

        await run_report(RUNNER, "export default () => 1")

        assert _sent(seen[0])["/workspace/design/README.md"] == FOLDER["README.md"]
        assert await backend.aread(f"{DRAFT_ROOT}design/README.md")


class TestARunGoesOnWithoutIt:
    @pytest.mark.parametrize(
        ("refusal", "reason"),
        [
            (bff_http.BffUnreachableError("down"), "the design system could not be fetched"),
            (bff_http.BffRefusedError("no", status=400, body={}), "the design system was refused (400)"),
        ],
    )
    async def test_a_failed_fetch_runs_without_the_folder_and_says_so(
        self, store, monkeypatch, bff, refusal, reason
    ) -> None:
        bff.refusal = refusal
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run_report(RUNNER, "export default () => 1")

        assert seen[0]["files"] == []
        assert f"design system not in the run: {reason}" in answer
        assert answer.startswith("status: ok")

    async def test_without_an_envelope_nothing_is_asked_and_the_report_says_so(self, store, monkeypatch, bff) -> None:
        monkeypatch.setattr(run, "_headers", lambda: (_ for _ in ()).throw(run._Refusal(run.NO_ENVELOPE, "x")))
        _runner(monkeypatch, _ok(), [])

        answer = await run_report(RUNNER, "export default () => 1")

        assert bff.calls == []
        assert "design system not in the run: the run carries no signed request context" in answer

    async def test_a_folder_past_the_input_budget_stays_out_and_is_named(self, store, monkeypatch, bff) -> None:
        monkeypatch.setattr(run, "MAX_INPUT_BYTES", 10)
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run_report(RUNNER, "export default () => 1")

        assert seen[0]["files"] == []
        assert "design system not in the run: its " in answer
        assert "do not fit beside this run's other inputs" in answer

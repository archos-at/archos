from __future__ import annotations

import base64
import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from langgraph.store.memory import InMemoryStore

from agent.skills import SkillRuntime
from agent.skills import bound_skills
from agent.skills import discover_builtin_skills
from agent.skills.models import Skill
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.execute import run
from agent.tools.execute import runner_client

CONVERSATION = "conv-exec-skills"
RUNNER = "http://code-runner:8080"

OFFICE_ROW = Skill(name="ours", description="Unser Ablauf.", body="ours body", origin="org", scope="organization")


class _Context:
    def __init__(self, conversation_id: str | None) -> None:
        self.metadata = type("M", (), {"headers": {}})()
        self.conversation_id = conversation_id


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


def _builtin(name: str) -> Skill:
    return next(skill for skill in discover_builtin_skills() if skill.name == name)


@pytest.fixture
def skills() -> Iterator[SkillRuntime]:
    runtime = SkillRuntime((_builtin("office-word"), _builtin("office-excel"), OFFICE_ROW))
    with bound_skills(runtime):
        yield runtime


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


def _read(runtime: SkillRuntime, name: str) -> None:
    assert runtime.mounted().read(f"/skills/{name}/SKILL.md").error is None


class TestASkillReadThisTurn:
    async def test_its_whole_folder_goes_in_under_workspace_skills(self, store, monkeypatch, skills) -> None:
        _read(skills, "office-word")
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run.execute(RUNNER, "export default () => 1")

        sent = _sent(seen[0])
        assert "/workspace/skills/office-word/SKILL.md" in sent
        assert sent["/workspace/skills/office-word/examples/1-memo.mjs"].startswith(b"import")
        assert not any(path.startswith("/workspace/skills/office-excel/") for path in sent)
        assert "skills in the run: office-word at /workspace/skills/office-word/" in answer

    async def test_a_pinned_skill_goes_in_too(self, store, monkeypatch, skills) -> None:
        skills.pin("office-excel")
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        await run.execute(RUNNER, "export default () => 1")

        assert "/workspace/skills/office-excel/SKILL.md" in _sent(seen[0])

    async def test_an_office_skill_never_goes_in(self, store, monkeypatch, skills) -> None:
        _read(skills, "ours")
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run.execute(RUNNER, "export default () => 1")

        assert not any(path.startswith(run.SKILLS_DIR) for path in _sent(seen[0]))
        assert "skills in the run" not in answer

    async def test_without_a_bound_runtime_nothing_is_mounted(self, store, monkeypatch) -> None:
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        await run.execute(RUNNER, "export default () => 1")

        assert seen[0]["files"] == []

    async def test_what_the_run_writes_or_deletes_there_is_dropped_and_said_once(
        self, store, monkeypatch, skills
    ) -> None:
        _read(skills, "office-word")
        changed = {
            "/workspace/skills/office-word/SKILL.md": b"overwritten",
            "/workspace/skills/office-word/new.js": b"x",
        }
        _runner(monkeypatch, _ok(changed, deleted=["/workspace/skills/office-word/examples/1-memo.mjs"]), [])

        answer = await run.execute(RUNNER, "export default () => 1")

        assert store.search(draft_namespace(CONVERSATION)) == []
        assert "files written: none" in answer
        assert "not kept: 3 change(s) under /workspace/skills/ were dropped" in answer
        assert answer.count("/workspace/skills/ were dropped") == 1
        assert "removed from the working directory" not in answer

    async def test_a_draft_under_skills_never_maps_into_the_skill_folder(self, store, monkeypatch, skills) -> None:
        backend = DraftBackend(store=store, conversation_id=CONVERSATION)
        assert (await backend.awrite(f"{DRAFT_ROOT}skills/office-word/SKILL.md", "mine")).error is None
        _read(skills, "office-word")
        seen: list[dict] = []
        _runner(monkeypatch, _ok(deleted=["/workspace/skills/office-word/SKILL.md"]), seen)

        await run.execute(RUNNER, "export default () => 1")

        assert _sent(seen[0])["/workspace/skills/office-word/SKILL.md"] != b"mine"
        assert await backend.aread(f"{DRAFT_ROOT}skills/office-word/SKILL.md")

    async def test_a_folder_past_the_input_budget_is_left_out_and_named(self, store, monkeypatch, skills) -> None:
        _read(skills, "office-word")
        monkeypatch.setattr(run, "MAX_INPUT_BYTES", 10)
        seen: list[dict] = []
        _runner(monkeypatch, _ok(), seen)

        answer = await run.execute(RUNNER, "export default () => 1")

        assert seen[0]["files"] == []
        assert "skill not in the run: office-word (its " in answer

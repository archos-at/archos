from __future__ import annotations

import base64
from typing import Any

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent.tools.execute import preview
from agent.tools.execute.design import DesignSystem
from agent.tools.execute.runner_client import RunnerUnavailable
from agent_host.routes import design_preview
from agent_host.routes.design_preview import DESIGN_PREVIEW_PATH
from agent_host.routes.design_preview import add_design_preview_routes

TOKEN = "real-secret"  # pragma: allowlist secret

DESIGN = {
    "name": "Büro Berger",
    "scope": "organization",
    "revision": "a" * 64,
    "files": [{"path": "design.json", "base64": base64.b64encode(b"{}").decode("ascii")}],
}
SKILL = [{"path": "scripts/memo.js", "base64": base64.b64encode(b"export default () => 1").decode("ascii")}]


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("CODE_RUNNER_URL", "http://code-runner:8080")
    router = APIRouter()
    add_design_preview_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def _post(client: TestClient, **overrides: Any):
    body = {"format": "pdf", "design": DESIGN, "skill": SKILL, **overrides}
    return client.post(DESIGN_PREVIEW_PATH, json=body, headers={"x-internal-token": TOKEN})


def test_answers_the_sample_the_skill_script_made_with_the_design_system_mounted(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    seen: dict[str, Any] = {}

    async def make_sample(
        runner_url: str, fmt: str, design: DesignSystem, skill: dict[str, bytes], imports: dict[str, dict[str, bytes]]
    ):
        seen.update(runner_url=runner_url, fmt=fmt, design=design, skill=skill, imports=imports)
        return preview.Sample(format=fmt, name="File-note.pdf", media_type="application/pdf", body=b"%PDF-1.7")

    monkeypatch.setattr(design_preview, "make_sample", make_sample)
    response = _post(client, imports=[{"name": "document-design", "files": SKILL}])

    assert response.status_code == 200
    assert response.json() == {
        "format": "pdf",
        "name": "File-note.pdf",
        "mediaType": "application/pdf",
        "base64": base64.b64encode(b"%PDF-1.7").decode("ascii"),
    }
    assert seen["runner_url"] == "http://code-runner:8080"
    assert seen["design"].mounted() == {"/workspace/design/design.json": b"{}"}
    assert seen["skill"] == {"scripts/memo.js": b"export default () => 1"}
    assert seen["imports"] == {"document-design": {"scripts/memo.js": b"export default () => 1"}}


def test_refuses_a_caller_without_the_internal_token(client: TestClient):
    assert client.post(DESIGN_PREVIEW_PATH, json={"format": "pdf", "design": DESIGN, "skill": SKILL}).status_code == 403


def test_no_runner_in_the_deployment_is_a_503(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("CODE_RUNNER_URL")
    assert _post(client).status_code == 503


def test_a_busy_runner_is_a_503_and_a_failed_sample_a_422_with_its_reason(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    async def busy(*_: Any) -> None:
        raise RunnerUnavailable("the code runner is busy", "busy")

    monkeypatch.setattr(design_preview, "make_sample", busy)
    assert _post(client).status_code == 503

    async def failed(*_: Any) -> None:
        raise preview.SampleFailed("TypeError: design.type.body is undefined")

    monkeypatch.setattr(design_preview, "make_sample", failed)
    response = _post(client)
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "TypeError: design.type.body is undefined"


def test_a_malformed_design_or_format_is_refused_before_anything_runs(client: TestClient):
    assert _post(client, design={"name": "x"}).status_code == 400
    assert _post(client, format="odt").status_code == 422
    assert _post(client, skill=[{"path": "scripts/memo.js", "base64": "%%%"}]).status_code == 400
    assert _post(client, imports=[{"name": "../design", "files": SKILL}]).status_code == 422

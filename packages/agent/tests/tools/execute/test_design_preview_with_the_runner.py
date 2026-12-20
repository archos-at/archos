from __future__ import annotations

import base64
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path
from typing import Any

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent.skills.runtime import imported_skills
from agent_host.routes.design_preview import DESIGN_PREVIEW_PATH
from agent_host.routes.design_preview import add_design_preview_routes

pytestmark = pytest.mark.code_runner

REPO = Path(__file__).resolve().parents[5]
RUNNER_DIR = REPO / "apps" / "code-runner"
DEFAULT_DESIGN = REPO / "apps" / "workspace" / "shared" / "document-design" / "default"
TOKEN = "preview-e2e-token"  # noqa: S105 - test fixture value  # pragma: allowlist secret

THEME_PART = {"docx": "word/theme/theme1.xml", "xlsx": "xl/theme/theme1.xml", "pptx": "ppt/theme/theme1.xml"}


def _design() -> dict[str, Any]:
    files = []
    for path in sorted(DEFAULT_DESIGN.rglob("*")):
        if not path.is_file():
            continue
        body = path.read_bytes()
        if path.name == "manifest.json":
            body = json.dumps({**json.loads(body), "locale": "de"}).encode("utf-8")
        files.append(
            {"path": path.relative_to(DEFAULT_DESIGN).as_posix(), "base64": base64.b64encode(body).decode("ascii")}
        )
    return {"name": "brand default", "scope": "platform", "revision": "e" * 64, "files": files}


@pytest.fixture(scope="module")
def seeded_skills(tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp("seeded-skills")
    subprocess.run(["node", "build/seeded-skills.mjs", str(out)], cwd=RUNNER_DIR, check=True)  # noqa: S603, S607 - the repository's own exporter
    return out


def _skill(root: Path, name: str) -> list[dict[str, str]]:
    folder = root / name
    return [
        {"path": path.relative_to(folder).as_posix(), "base64": base64.b64encode(path.read_bytes()).decode("ascii")}
        for path in sorted(folder.rglob("*"))
        if path.is_file()
    ]


def _imports(root: Path, name: str) -> list[dict[str, Any]]:
    wanted = imported_skills(_files(root, name))
    found: list[dict[str, Any]] = []
    while wanted:
        skill = wanted.pop(0)
        if skill == name or any(entry["name"] == skill for entry in found):
            continue
        found.append({"name": skill, "files": _skill(root, skill)})
        wanted.extend(imported_skills(_files(root, skill)))
    return found


def _files(root: Path, name: str) -> dict[str, bytes]:
    folder = root / name
    return {path.relative_to(folder).as_posix(): path.read_bytes() for path in folder.rglob("*") if path.is_file()}


@pytest.fixture
def client(runner_url: str, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("CODE_RUNNER_URL", runner_url)
    router = APIRouter()
    add_design_preview_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


@pytest.mark.parametrize(
    ("fmt", "name", "magic"),
    [
        ("pdf", "File-note.pdf", b"%PDF-"),
        ("docx", "Building-description.docx", b"PK"),
        ("xlsx", "Room-schedule.xlsx", b"PK"),
        ("pptx", "Client-meeting.pptx", b"PK"),
    ],
)
def test_each_format_skill_makes_its_sample_in_the_design_system_as_a_run_does(
    client: TestClient, seeded_skills: Path, fmt: str, name: str, magic: bytes
):
    response = client.post(
        DESIGN_PREVIEW_PATH,
        json={
            "format": fmt,
            "design": _design(),
            "skill": _skill(seeded_skills, fmt),
            "imports": _imports(seeded_skills, fmt),
        },
        headers={"x-internal-token": TOKEN},
    )

    assert response.status_code == 200, response.text
    answer = response.json()
    body = base64.b64decode(answer["base64"])
    assert (answer["format"], answer["name"]) == (fmt, name)
    assert body.startswith(magic)
    if fmt == "pdf":
        faces = re.findall(rb"/FontName\s*/[A-Z]{6}\+(\S+)", body)
        assert any(face.startswith(b"GeneralSans") for face in faces), faces
    else:
        theme = zipfile.ZipFile(io.BytesIO(body)).read(THEME_PART[fmt]).decode("utf-8")
        assert theme == (DEFAULT_DESIGN / "build" / "office-theme.xml").read_text("utf-8")

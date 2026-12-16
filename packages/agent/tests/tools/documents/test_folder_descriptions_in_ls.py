from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import EstateBackend

from agent.tools.workspace import register
from agent.tools.workspace.client import ToolResult

ROWS = [
    FileRow(file_name="Bescheid_2026.pdf", shelf="project", collection="proj_a", folder="04_Einreichung"),
    FileRow(file_name="Foto_01.jpg", shelf="project", collection="proj_a", folder="Fotos"),
]


def _folder(path: str, description: str | None) -> dict:
    return {"id": path, "parentId": None, "name": path, "path": path, "description": description}


def _backend() -> EstateBackend:
    async def rows():
        return ROWS

    async def none():
        return []

    return EstateBackend(SimpleNamespace(), rows_loader=rows, restricted_loader=none)


@pytest.fixture
def asked(monkeypatch) -> list[tuple[str, dict]]:
    calls: list[tuple[str, dict]] = []

    async def door(name, input):  # noqa: A002 - the server's own argument name
        calls.append((name, input))
        folders = [_folder("04_Einreichung", "Nur freigegebene Fassungen für die Behörde."), _folder("Fotos", None)]
        return ToolResult(text="", structured={"folders": folders, "rootAccess": "read"})

    monkeypatch.setattr(register, "read_operation_result", door)
    monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: "project-1")
    return calls


async def test_ls_shows_what_the_office_wrote_each_folder_is_for(asked):
    listed = (await _backend().ls("/project/")).text
    line = next(line for line in listed.splitlines() if line.startswith("04_Einreichung/"))
    assert "What the office wrote it is for: „Nur freigegebene Fassungen für die Behörde.“" in line
    fotos = next(line for line in listed.splitlines() if line.startswith("Fotos/"))
    assert "office wrote" not in fotos
    assert asked == [("folder-list", {"view": "folders", "params": {"id": "project-1"}})]


async def test_a_refused_folder_list_lists_without_descriptions(monkeypatch):
    async def refused(name, input):  # noqa: A002 - the server's own argument name
        return ToolResult(text="refused", is_error=True, problem={"status": 403})

    monkeypatch.setattr(register, "read_operation_result", refused)
    monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: "project-1")
    listed = (await _backend().ls("/project/")).text
    assert "04_Einreichung/" in listed and "office wrote" not in listed


async def test_a_listing_without_a_project_asks_for_no_descriptions(monkeypatch, asked):
    monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: None)
    listed = (await _backend().ls("/project/")).text
    assert "04_Einreichung/" in listed and "office wrote" not in listed
    assert asked == []

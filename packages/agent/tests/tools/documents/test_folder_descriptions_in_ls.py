from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import EstateBackend

from agent.knowledge import estate_tree_client
from agent.knowledge.estate_tree_client import EstateFolder
from agent.knowledge.estate_tree_client import EstateTree

ROWS = [
    FileRow(file_name="Bescheid_2026.pdf", shelf="project", collection="proj_a", folder="04_Einreichung"),
    FileRow(file_name="Foto_01.jpg", shelf="project", collection="proj_a", folder="Fotos"),
]


def _folder(path: str, description: str | None) -> EstateFolder:
    return EstateFolder(id=path, parent_id=None, name=path, path=path, description=description, card=None)


def _backend() -> EstateBackend:
    async def rows():
        return ROWS

    async def none():
        return []

    return EstateBackend(SimpleNamespace(), rows_loader=rows, restricted_loader=none)


@pytest.fixture
def asked(monkeypatch) -> list[str]:
    shelves: list[str] = []

    async def tree(shelf, envelope, **_):
        shelves.append(shelf)
        folders = (_folder("04_Einreichung", "Nur freigegebene Fassungen für die Behörde."), _folder("Fotos", None))
        return EstateTree(
            shelf=shelf, collection="proj_a", folders=folders, folders_truncated=False, documents=(), next_cursor=None
        )

    monkeypatch.setattr(estate_tree_client, "read_estate_tree", tree)
    monkeypatch.setattr("agent.project_context.get_request_envelope_from_context", lambda: ("header", "signature"))
    return shelves


async def test_ls_shows_what_the_office_wrote_each_folder_is_for(asked):
    listed = (await _backend().ls("/project/")).text
    line = next(line for line in listed.splitlines() if line.startswith("04_Einreichung/"))
    assert "What the office wrote it is for: „Nur freigegebene Fassungen für die Behörde.“" in line
    fotos = next(line for line in listed.splitlines() if line.startswith("Fotos/"))
    assert "office wrote" not in fotos
    assert asked == ["project"]


async def test_ls_of_the_folder_itself_and_the_tree_carry_its_description(asked):
    inside = (await _backend().ls("/project/04_Einreichung/")).text
    assert "What the office wrote it is for: „Nur freigegebene" in inside.splitlines()[1]
    tree = (await _backend().ls("/project/", depth=2)).text
    assert "What the office wrote it is for: „Nur freigegebene" in tree


async def test_a_listing_without_a_signed_requester_lists_without_descriptions(monkeypatch):
    monkeypatch.setattr("agent.project_context.get_request_envelope_from_context", lambda: (None, None))
    listed = (await _backend().ls("/project/")).text
    assert "04_Einreichung/" in listed and "office wrote" not in listed

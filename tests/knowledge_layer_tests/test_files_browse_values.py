from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.estate.tool import SHELF_BY_PATH
from knowledge_layer.estate.tool import FilesBrowseConfig
from knowledge_layer.estate.tool import files_browse


class _Estate:
    def __init__(self, _config: object) -> None:
        pass

    async def ls(self, path: str, *, depth: int = 1) -> SimpleNamespace:
        return SimpleNamespace(text=f"ls {path} {depth}", status="success")

    async def grep(self, pattern: str, **_given: object) -> SimpleNamespace:
        return SimpleNamespace(text=f"grep {pattern}")


@pytest.fixture
def listed(monkeypatch) -> list[dict]:
    calls: list[dict] = []

    async def _listing(_config: object, **arguments: object) -> str:
        calls.append(arguments)
        return "listing"

    monkeypatch.setattr("knowledge_layer.browse.listing", _listing)
    monkeypatch.setattr("knowledge_layer.estate.backend.EstateBackend", _Estate)
    return calls


async def _call(**given: object) -> str:
    async with files_browse(FilesBrowseConfig(), MagicMock()) as info:
        return await info.single_fn(info.input_schema(**given))


@pytest.mark.parametrize(
    ("given", "arguments"),
    [
        (
            {"how": "tree", "path": "/project/Einreichung", "depth": 3},
            {"folder": "/project/Einreichung", "view": "tree", "depth": 3},
        ),
        ({"how": "tree"}, {"view": "tree"}),
        (
            {"how": "revisions", "path": "/project/Pläne/EP-01.pdf.md"},
            {"revisions_of": "EP-01.pdf", "folder": "/project/Pläne"},
        ),
        (
            {"how": "revisions", "path": "EP-01.pdf", "compare_to": "previous"},
            {"revisions_of": "EP-01.pdf", "compare_to": "previous"},
        ),
        ({"how": "list", "shelf": "base"}, {"shelf": "base"}),
        (
            {"how": "list", "path": "Einreichung", "sort": "newest", "offset": 50},
            {"folder": "Einreichung", "sort": "newest", "offset": 50},
        ),
    ],
)
async def test_a_tree_the_revisions_or_a_narrowed_list_answer_as_the_file_listing(listed, given, arguments) -> None:
    assert await _call(**given) == "listing"
    assert listed == [arguments]


async def test_a_plain_list_of_a_mount_path_is_the_estate_listing(listed) -> None:
    assert await _call(how="list", path="/project/", depth=2) == "ls /project/ 2"
    assert await _call(how="list") == "ls / 1"
    assert listed == []


async def test_the_revisions_need_the_document_and_a_grep_takes_its_shelf_from_the_path(listed) -> None:
    assert 'how="revisions"' in await _call(how="revisions")
    assert await _call(how="grep", pattern="Sprinkler", shelf="personal") == SHELF_BY_PATH
    assert await _call(how="grep", pattern="Sprinkler") == "grep Sprinkler"
    assert listed == []

import asyncio
import hashlib
from pathlib import Path

import httpx
import pytest

from cad_connector.download import DownloadFailed, download
from fake_workspace import DOWNLOADS, FakeWorkspace

ARCHIVE = bytes(range(256)) * 4096


async def _nothing() -> None:
    return None


def fetch(workspace: FakeWorkspace, target: Path, name: str = "connector.zip", size: int = len(ARCHIVE)) -> None:
    async def fetching() -> None:
        async with httpx.AsyncClient() as client:
            address = f"{workspace.url}{DOWNLOADS}{name}"
            await download(client, address, workspace.url, target, size, _nothing, lambda: False, lambda _: 0.01)

    asyncio.run(fetching())


@pytest.fixture
def served(workspace) -> FakeWorkspace:
    workspace.downloads["connector.zip"] = ARCHIVE
    return workspace


def test_a_download_fails_over_and_is_tried_again(served, tmp_path):
    served.failing_downloads = 2
    fetch(served, tmp_path / "connector.zip")
    assert hashlib.sha256((tmp_path / "connector.zip").read_bytes()).digest() == hashlib.sha256(ARCHIVE).digest()
    assert len(served.fetched) == 3


def test_a_cut_download_goes_on_from_where_it_stopped(served, tmp_path):
    served.cut_download_after = 100_000
    fetch(served, tmp_path / "connector.zip")
    assert (tmp_path / "connector.zip").read_bytes() == ARCHIVE
    assert served.fetched[-1] == ("connector.zip", "bytes=100000-")


def test_what_was_kept_from_an_earlier_try_is_not_fetched_again(served, tmp_path):
    (tmp_path / "connector.zip").write_bytes(ARCHIVE[:5000])
    fetch(served, tmp_path / "connector.zip")
    assert (tmp_path / "connector.zip").read_bytes() == ARCHIVE
    assert served.fetched == [("connector.zip", "bytes=5000-")]


def test_a_download_larger_than_the_release_says_is_refused(served, tmp_path):
    with pytest.raises(DownloadFailed) as failed:
        fetch(served, tmp_path / "connector.zip", size=len(ARCHIVE) - 1)
    assert failed.value.reason == "size"


def test_a_download_that_never_comes_ends_after_its_tries(served, tmp_path):
    with pytest.raises(DownloadFailed) as failed:
        fetch(served, tmp_path / "connector.zip", name="missing.zip")
    assert failed.value.reason == "download"
    assert len(served.fetched) == 6

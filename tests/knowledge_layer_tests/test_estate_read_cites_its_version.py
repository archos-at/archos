from __future__ import annotations

from knowledge_layer import stored_pages
from knowledge_layer_testing.estate_read import PAGES
from knowledge_layer_testing.estate_read import _backend
from knowledge_layer_testing.estate_read import _capture  # noqa: F401 - autouse fixture

from agent.common.source_records import SourceVersion
from agent.common.version_ref import ServedVersion

VERSION_ID = "cccccccc-0000-4000-8000-000000000002"
SERVED = ServedVersion(
    version_id=VERSION_ID,
    number=2,
    state="superseded",
    index_code=None,
    content_hash="sha256:ab12",
    is_current=False,
    current=None,
    newer_draft=None,
    count=3,
)
PINNED = SourceVersion(id=VERSION_ID, number=2, content_hash="sha256:ab12")


def _served_reader(served: ServedVersion | None):
    async def read(collection, file_name, *, wanted=None, document_id=None, opening=False, version=None):
        if file_name != "Brandschutzkonzept.pdf":
            return None
        pages = [stored_pages.Page(number=n, text=t) for n, t in sorted(PAGES.items()) if wanted is None or n in wanted]
        return stored_pages.PageText(pages=pages, origin="stored", page_count=len(PAGES), served=served)

    return read


class TestReadFile:
    async def test_each_page_read_carries_the_version_it_was_served(self) -> None:
        backend = _backend(page_reader=_served_reader(SERVED))
        result = await backend.read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1-2")
        assert [hit.version for hit in result.hits] == [PINNED, PINNED]
        assert f"Fassung: v2 (version_id {VERSION_ID}, content hash sha256:ab12)" in result.text

    async def test_a_file_with_no_version_history_pins_nothing(self) -> None:
        unversioned = ServedVersion(None, None, "published", None, None, True, None, None, 0)
        backend = _backend(page_reader=_served_reader(unversioned))
        result = await backend.read_file("/project/Gutachten/Brandschutz/Brandschutzkonzept.pdf.md", pages="1")
        assert [hit.version for hit in result.hits] == [None]
        assert "Fassung:" not in result.text

from __future__ import annotations

import pytest
from knowledge_layer import stored_pages

from agent.common.stored_file import StoredFileUnavailable
from agent.common.version_ref import parse_selector


def _chunks_never_read(collection, file_name, document_id):
    raise AssertionError("a refused or versioned read must never fall back to the search index")


def _refusing(reason: str):
    async def locate(collection, file_name, document_id=None, version=None):
        raise StoredFileUnavailable(reason)

    return locate


@pytest.mark.parametrize("reason", ["refused", "version_held", "no_such_version", "ambiguous"])
async def test_a_refusal_is_final_and_never_answered_from_the_index(reason: str) -> None:
    with pytest.raises(stored_pages.StoredReadRefused):
        await stored_pages.read_pages("proj_1", "Plan.pdf", locate=_refusing(reason), read_chunks=_chunks_never_read)


async def test_a_named_version_is_never_rebuilt_from_the_index() -> None:
    with pytest.raises(stored_pages.StoredReadRefused):
        await stored_pages.read_pages(
            "proj_1",
            "Plan.pdf",
            locate=_refusing("missing"),
            read_chunks=_chunks_never_read,
            version=parse_selector("v2"),
        )


async def test_only_a_file_not_stored_yet_falls_back_to_the_current_version_in_the_index() -> None:
    rows = [(1, "Seite eins", {"page_label": "1"})]

    text = await stored_pages.read_pages("proj_1", "Plan.pdf", locate=_refusing("missing"), read_chunks=lambda *_: rows)

    assert text is not None and text.rebuilt


def _never_located(collection, file_name, document_id=None, version=None):
    raise AssertionError("the base corpus is no office document: the document store is never asked")


@pytest.mark.parametrize("collection", ["base_corpus", "oib_knowledge"])
async def test_the_base_corpus_is_read_from_the_index_without_asking_the_document_store(collection: str) -> None:
    rows = [(3, "Punkt 3.1 Brandabschnitte", {"page_label": "3"})]

    text = await stored_pages.read_pages(
        collection, "oib-rl-2-2023-text-80c174ce27a0.pdf", locate=_never_located, read_chunks=lambda *_: rows
    )

    assert text is not None and text.rebuilt
    assert text.pages[0].number == 3


async def test_a_base_corpus_file_has_no_versions_to_name() -> None:
    with pytest.raises(stored_pages.StoredReadRefused, match="has no versions"):
        await stored_pages.read_pages(
            "base_corpus",
            "oib-rl-2-2023-text-80c174ce27a0.pdf",
            locate=_never_located,
            read_chunks=_chunks_never_read,
            version=parse_selector("v2"),
        )

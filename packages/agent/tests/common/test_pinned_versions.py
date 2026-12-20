from __future__ import annotations

import asyncio

from agent.common.pinned_versions import pin_versions
from agent.common.pinned_versions import pinned_version
from agent.common.plan_documents import sanitize_plan_documents
from agent.common.stored_file import document_file_query
from agent.common.version_ref import VersionSelector

DOC = "00000000-0000-4000-8000-00000000000a"
OTHER = "00000000-0000-4000-8000-00000000000b"
VERSION = "00000000-0000-4000-8000-0000000000aa"


def _plan():
    return sanitize_plan_documents(
        {"basis": [{"name": "Raumliste.xlsx", "shelf": "project", "documentId": DOC, "versionId": VERSION}, "b.pdf"]}
    )


def test_a_run_on_earlier_versions_asks_the_bff_for_that_version():
    with pin_versions(_plan()):
        assert document_file_query("p_x", "Raumliste.xlsx", DOC) == {
            "collection": "p_x",
            "filename": "Raumliste.xlsx",
            "documentId": DOC,
            "version": VERSION,
        }
        assert "version" not in document_file_query("p_x", "b.pdf", OTHER)


def test_outside_a_pinned_run_every_file_is_read_as_it_is_now():
    assert pinned_version(DOC) is None
    assert "version" not in document_file_query("p_x", "Raumliste.xlsx", DOC)


def test_the_pin_reaches_a_read_on_a_worker_thread():
    with pin_versions(_plan()):
        assert asyncio.run(asyncio.to_thread(pinned_version, DOC)) == VersionSelector(VERSION)


def test_a_pinned_version_with_no_stored_text_is_never_rebuilt_from_current_chunks():
    from knowledge_layer import stored_pages

    async def nothing_stored(*_args, **_kwargs):
        return None

    def current_chunks(*_args):
        raise AssertionError("the current version's chunks were read for a pinned run")

    with pin_versions(_plan()):
        text = asyncio.run(
            stored_pages.read_pages(
                "p_x", "Raumliste.xlsx", locate=nothing_stored, read_chunks=current_chunks, document_id=DOC
            )
        )
    assert text is None

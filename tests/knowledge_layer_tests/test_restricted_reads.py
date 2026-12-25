from __future__ import annotations

import importlib
import io
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import stand_in_file_service
from agent_testing.turn_decision import signed_decision
from knowledge_layer import vision_credentials
from knowledge_layer.browse import ListFilesConfig
from knowledge_layer.browse import list_files
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig
from langchain_core.messages import ToolMessage

from agent.common.focus_file import set_turn_intent
from agent.common.source_kinds import Shelf
from agent.common.stored_file import StoredFile
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import facts_of
from agent.common.tool_facts import with_facts
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.knowledge import restricted_use as ru
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection
from agent.knowledge.turn_inventory import set_turn_documents

PROJ = "proj_11111111-1111-1111-1111-111111111111"
R = PROJ + "_rabcdefabcdef"
SALARIES = "Gehaltsliste_2026.pdf"
SALARY_SUMMARY = "Gehälter: GF 182.000 EUR, Bauleiter 74.000 EUR"


def _builder() -> MagicMock:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    return builder


def _chunk(collection: str, *, punkt: str = "1", page: int = 1, content: str = SALARY_SUMMARY) -> Chunk:
    return Chunk(
        chunk_id=f"{collection}-{punkt}",
        content=content,
        score=0.7,
        file_name=SALARIES,
        page_number=page,
        display_citation=f"{SALARIES}, p.{page}",
        content_type=ContentType.TEXT,
        metadata={"clause_id": punkt, "page_label": str(page), "collection": collection},
    )


class _Store:
    def __init__(self, chunks: list[Chunk]) -> None:
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        return SimpleNamespace(
            chunks=[chunk for chunk in self.chunks if chunk.metadata.get("collection") == collection_name],
            success=True,
            error_message=None,
        )


@pytest.fixture
def scope(monkeypatch):
    token = bind_turn_decision(
        signed_decision(
            may={
                "shelves": [
                    {"collection": "base_corpus", "shelf": Shelf.BASE.value},
                    {"collection": PROJ, "shelf": Shelf.PROJECT.value},
                    {"collection": R, "shelf": Shelf.PROJECT.value},
                ],
                "restrictedCollections": [R],
            }
        )
    )
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda collections: {})
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})

    async def _docs(collection):
        if collection == R:
            return [AvailableDocument(file_name=SALARIES, summary=SALARY_SUMMARY)]
        if collection == PROJ:
            return [AvailableDocument(file_name="Grundriss_EG.pdf")]
        return []

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", _docs)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _docs)
    store = _Store([])
    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: store)
    set_turn_documents(None)
    yield store
    set_turn_documents(None)
    reset_turn_decision(token)


@pytest.fixture
def use(monkeypatch):
    asked: list[list[str]] = []

    def _admit(bound, collections):
        asked.append(list(collections))
        bound.admitted.update(collections)
        bound.note_recorded()
        return set(collections)

    monkeypatch.setattr(ru, "admit", _admit)
    bound = ru.RestrictedUse(
        organization_id="org", user_id="u", conversation_id="c", project_id="p", drawable={R}, confined=False
    )
    token = ru.bind_restricted_use(bound)
    bound.asked = asked  # type: ignore[attr-defined]
    yield bound
    ru.reset_restricted_use(token)


async def _round(run, name: str) -> tuple[ToolMessage, list[Any]]:
    with collecting_facts() as facts:
        content = await run()
    message = ToolMessage(content=content, tool_call_id="call-1", name=name, artifact=with_facts(None, facts))
    return message, await ru.admit_tool_results([message])


async def _list_files(**kwargs) -> str:
    async with list_files(ListFilesConfig(), _builder()) as info:
        return await info.single_fn(info.input_schema(**kwargs))


async def _read(**kwargs) -> str:
    async with read_passage(ReadPassageConfig(), _builder()) as info:
        return await info.single_fn(info.input_schema(**kwargs))


async def test_the_scope_really_carries_the_restricted_folder(scope, use):
    from agent.knowledge.scoping import get_scoped_collections_from_context

    assert R in [entry.collection for entry in get_scoped_collections_from_context()]


async def test_list_files_never_lists_a_restricted_file_when_the_inventory_failed(scope, use):
    message, admitted = await _round(_list_files, "list_files")

    assert "Grundriss_EG.pdf" in message.content
    assert SALARIES not in message.content and "182.000" not in message.content
    assert use.asked == [] and use.confined is False
    assert admitted[0] is message


async def test_list_files_never_lists_a_restricted_row_the_turn_bound(scope, use):
    set_turn_documents(
        [
            {"file_name": "Grundriss_EG.pdf", "collection": PROJ, "shelf": "project"},
            {"file_name": SALARIES, "summary": SALARY_SUMMARY, "collection": R, "shelf": "project"},
        ]
    )
    text = await _list_files(name_contains="gehalt")

    assert SALARIES not in text and "182.000" not in text


async def test_read_passage_suggests_no_restricted_file_before_it_is_admitted(scope, use):
    message, _ = await _round(lambda: _read(document="Gehaltsliste 2026.pdf", page=1), "read_passage")

    assert "No document in scope is named" in message.content
    assert SALARIES not in message.content and R not in message.content
    assert "1 document(s) are readable" in message.content
    assert use.asked == [] and use.confined is False


async def test_read_passage_suggests_a_restricted_file_once_its_folder_was_admitted(scope, use):
    use.admitted.add(R)

    text = await _read(document="Gehaltsliste 2026.pdf", page=1)

    assert SALARIES in text


async def test_view_image_result_of_a_restricted_folder_the_turn_may_not_draw_on_is_withheld():
    bound = ru.RestrictedUse(
        organization_id="org", user_id="u", conversation_id="c", project_id="p", drawable=set(), confined=True
    )
    message = ToolMessage(
        content=[
            {"type": "text", "text": f"Uploaded image 'Gehalt.png' from collection '{R}'"},
            {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,AAAA"}},
        ],
        tool_call_id="call-1",
    )
    token = ru.bind_restricted_use(bound)
    try:
        out = await ru.admit_tool_results([message])
    finally:
        ru.reset_restricted_use(token)
    assert out[0].content == ru.WITHHELD_NOTICE and out[0].tool_call_id == "call-1"
    assert (await ru.admit_tool_results([message]))[0].content == ru.WITHHELD_NOTICE


async def test_read_passage_does_not_confirm_a_hidden_document_has_no_such_page(scope, use):
    text = await _read(document=SALARIES, page=99)

    assert "No passage at" not in text and "is registered" not in text
    assert "No document in scope is named" in text


async def test_read_passage_says_no_such_page_once_the_folder_was_admitted(scope, use):
    use.admitted.add(R)

    text = await _read(document=SALARIES, page=99)

    assert "No passage at" in text


async def test_read_passage_reports_a_restricted_passage_and_it_is_admitted(scope, use):
    scope.chunks = [_chunk(R)]

    message, admitted = await _round(lambda: _read(document=SALARIES, page=1), "read_passage")

    assert facts_of(message).collections == [R]
    assert use.asked == [[R]] and use.confined is True
    assert "182.000" in admitted[0].content


async def test_read_passage_withholds_a_restricted_passage_the_bff_refuses(scope, use, monkeypatch):
    scope.chunks = [_chunk(R)]
    monkeypatch.setattr(ru, "admit", lambda bound, collections: set())

    _message, admitted = await _round(lambda: _read(document=SALARIES, page=1), "read_passage")

    assert admitted[0].content == ru.WITHHELD_NOTICE


async def test_exact_search_reports_every_collection_its_match_table_names(monkeypatch):
    from knowledge_layer.browse import exact as browse_exact
    from knowledge_layer.browse import phrase_pattern

    class _Retriever:
        async def find_text(self, collection, pattern, *, filters, limit):
            return [_chunk(collection, content="Gehalt 182.000 EUR")] if collection == R else []

    monkeypatch.setattr(importlib.import_module("knowledge_layer.search.results"), "format_results", _no_passages)
    monkeypatch.setattr(
        importlib.import_module("knowledge_layer.read_passage.tool"), "_passage_result", lambda chunks, query: None
    )
    entries = [ScopedCollection(PROJ, Shelf.PROJECT), ScopedCollection(R, Shelf.PROJECT)]

    async def run():
        return await browse_exact._search(_Retriever(), entries, ["Gehalt"], phrase_pattern(["Gehalt"]), {})

    message, _ = await _round(run, "knowledge_search")

    assert facts_of(message).collections == [R]


def _no_passages(*_args, **_kwargs) -> str:
    return "passages"


def test_a_failed_restricted_collection_is_never_named_in_a_message():
    from knowledge_layer.browse.messages import search_failed_message

    text = search_failed_message(["Gehalt"], [PROJ, R])

    assert R not in text and PROJ in text


def _png() -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.fixture
def image_tool(monkeypatch):
    import knowledge_layer.view_image as vi

    asked: list[tuple[str, str]] = []

    async def _resolve(collection, file_name, organization_id=None, document_id=None, version=None, strict=False):
        asked.append((collection, file_name))
        return StoredFile(ORGANISATION, FILE_ID)

    stand_in_file_service(monkeypatch).hold(data=_png(), media="image/png")
    monkeypatch.setattr(vi, "locate", _resolve)
    monkeypatch.setattr(vision_credentials, "vlm_configured", lambda: True)
    monkeypatch.setattr(vi, "try_consume_image_view", lambda *_kind: True)

    async def view(*, file_name: str, collection: str):
        result = await vi.render_view(file_name, 1, collection)
        return result.blocks() if isinstance(result, vi.View) else result

    view.asked = asked  # type: ignore[attr-defined]
    return view


def _scope_of(_monkeypatch, *names: str) -> None:
    shelves = [{"collection": name, "shelf": Shelf.PROJECT.value} for name in names]
    restricted = [name for name in names if name == R]
    bind_turn_decision(signed_decision(may={"shelves": shelves, "restrictedCollections": restricted}))


async def test_view_image_refuses_a_restricted_collection_outside_the_turn_before_any_lookup(monkeypatch, image_tool):
    _scope_of(monkeypatch, PROJ)

    message, admitted = await _round(lambda: image_tool(file_name="Gehalt.png", collection=R), "look")

    assert image_tool.asked == []
    assert isinstance(message.content, str) and "not in a collection this turn may read" in message.content
    assert R not in message.content
    assert admitted[0] is message


async def test_view_image_refuses_a_restricted_collection_in_scope_but_not_drawable(monkeypatch, image_tool):
    _scope_of(monkeypatch, PROJ, R)
    bound = ru.RestrictedUse(organization_id="o", user_id="u", conversation_id="c", project_id="p", drawable=set())
    token = ru.bind_restricted_use(bound)
    try:
        result = await image_tool(file_name="Gehalt.png", collection=R)
    finally:
        ru.reset_restricted_use(token)

    assert image_tool.asked == [] and isinstance(result, str)


async def test_view_image_refuses_an_open_collection_outside_the_scope(monkeypatch, image_tool):
    _scope_of(monkeypatch, PROJ)

    result = await image_tool(file_name="plan.png", collection="proj_22222222-2222-2222-2222-222222222222")

    assert image_tool.asked == [] and isinstance(result, str)


async def test_view_image_of_a_drawable_restricted_folder_is_reported_and_admitted(monkeypatch, image_tool, use):
    _scope_of(monkeypatch, PROJ, R)

    message, admitted = await _round(lambda: image_tool(file_name="Gehalt.png", collection=R), "look")

    assert image_tool.asked == [(R, "Gehalt.png")]
    assert facts_of(message).collections == [R]
    assert use.asked == [[R]] and use.confined is True
    assert admitted[0].content[1]["type"] == "image_url"


async def test_view_image_reaches_an_open_collection_in_scope_without_admitting_anything(monkeypatch, image_tool, use):
    _scope_of(monkeypatch, PROJ, R)

    message, admitted = await _round(lambda: image_tool(file_name="plan.png", collection=PROJ), "look")

    assert image_tool.asked == [(PROJ, "plan.png")]
    assert facts_of(message).collections == [PROJ]
    assert use.asked == [] and admitted[0] is message


async def test_the_lookup_echoes_the_turns_signed_envelope(monkeypatch):
    from knowledge_layer.view_image import locate

    from agent.common import bff_http

    seen: list[dict[str, str]] = []

    def get_json(path, *, timeout, query=None, headers=None):
        seen.append(dict(headers or {}))
        return {"fileId": FILE_ID}

    monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
    monkeypatch.setattr(bff_http, "get_json", get_json)
    monkeypatch.setattr("agent.project_context.get_request_envelope_from_context", lambda: ("ZW52ZWxvcGU", "c2ln"))

    assert await locate(PROJ, "plan.png", ORGANISATION) == StoredFile(ORGANISATION, FILE_ID, {"fileId": FILE_ID})
    assert seen[-1]["x-request-context"] == "ZW52ZWxvcGU"
    assert seen[-1]["x-request-context-sig"] == "c2ln"

    monkeypatch.setattr("agent.project_context.get_request_envelope_from_context", lambda: (None, None))
    await locate(PROJ, "plan.png", ORGANISATION)
    assert "x-request-context" not in seen[-1]


async def test_the_lookup_carries_the_revision_the_bff_names(monkeypatch):
    from knowledge_layer.view_image import locate

    from agent.common import bff_http

    body = {"fileId": FILE_ID, "versionId": "v-7"}
    monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
    monkeypatch.setattr(bff_http, "get_json", lambda path, **_kw: dict(body))

    stored = await locate(PROJ, "plan.png", ORGANISATION)
    assert stored is not None and (stored.file_id, stored.version_id) == (FILE_ID, "v-7")

    del body["versionId"]
    assert (await locate(PROJ, "plan.png", ORGANISATION)).version_id is None


PERSONAL = "personal_org_org-1__user_user_1"
NOTES = "Notizen_Wettbewerb.pdf"


@pytest.fixture
def personal_scope(monkeypatch):
    token = bind_turn_decision(
        signed_decision(
            may={
                "shelves": [
                    {"collection": "s_c", "shelf": Shelf.SESSION.value},
                    {"collection": PERSONAL, "shelf": Shelf.PERSONAL.value},
                ],
                "restrictedCollections": [PERSONAL],
            }
        )
    )
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda collections: {})
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})

    async def _docs(collection):
        if collection == PERSONAL:
            return [AvailableDocument(file_name=NOTES)]
        if collection == "s_c":
            return [AvailableDocument(file_name="Skizze.pdf")]
        return []

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", _docs)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _docs)
    set_turn_documents(None)
    yield
    set_turn_documents(None)
    reset_turn_decision(token)


@pytest.fixture
def personal_use(use):
    use.drawable = {PERSONAL}
    return use


async def test_list_files_reports_meine_ablage_when_asked_for_it(personal_scope, personal_use):
    message, admitted = await _round(lambda: _list_files(shelf="personal"), "list_files")

    assert NOTES in message.content and "Skizze.pdf" not in message.content
    assert personal_use.asked == [[PERSONAL]]
    assert admitted[0] is message


@pytest.mark.parametrize("revisions_of", [None, NOTES])
async def test_a_preset_without_meine_ablage_refuses_it_before_reading_it(personal_scope, personal_use, revisions_of):
    set_turn_intent(source_preset="law")
    try:
        text = await _list_files(shelf="personal", revisions_of=revisions_of)
    finally:
        set_turn_intent()

    assert NOTES not in text and "Meine Ablage" in text
    assert personal_use.asked == []


async def test_list_files_without_a_shelf_lists_no_meine_ablage_file(personal_scope, personal_use):
    message, _ = await _round(_list_files, "list_files")

    assert "Skizze.pdf" in message.content and NOTES not in message.content
    assert personal_use.asked == [] and personal_use.confined is False


async def test_list_files_says_meine_ablage_is_closed_where_the_turn_may_not_draw_on_it(personal_scope, use):
    use.drawable = set()

    message, _ = await _round(lambda: _list_files(shelf="personal"), "list_files")

    assert "Meine Ablage is not read in this conversation" in message.content
    assert NOTES not in message.content and use.asked == []


@pytest.mark.parametrize("narrowing", [{"file_name": NOTES}, {"folder": "Wettbewerb"}])
async def test_the_exact_search_narrows_meine_ablage_to_the_file_or_folder_named(
    personal_scope, personal_use, monkeypatch, narrowing
):
    from knowledge_layer.browse import exact_search

    async def _filed(collection):
        return [AvailableDocument(file_name=NOTES, folder_path="Wettbewerb")] if collection == PERSONAL else []

    monkeypatch.setattr("agent.knowledge.get_available_documents_async", _filed)
    monkeypatch.setattr(importlib.import_module("knowledge_layer.search.results"), "format_results", _no_passages)
    monkeypatch.setattr(
        importlib.import_module("knowledge_layer.read_passage.tool"), "_passage_result", lambda chunks, query: None
    )
    asked: list[tuple[str, dict[str, Any]]] = []

    class _Retriever:
        async def find_text(self, collection, pattern, *, filters, limit):
            asked.append((collection, filters))
            return [_chunk(collection, content="Traufhoehe 9,5 m")]

    entries = [ScopedCollection("s_c", Shelf.SESSION), ScopedCollection(PERSONAL, Shelf.PERSONAL)]
    message, _ = await _round(
        lambda: exact_search(
            entries,
            "Traufhoehe",
            search_config=KnowledgeRetrievalConfig(),
            retriever=_Retriever(),
            shelf="personal",
            **narrowing,
        ),
        "knowledge_search",
    )

    assert "No file in scope" not in message.content
    assert [collection for collection, _ in asked] == [PERSONAL]
    assert personal_use.asked == [[PERSONAL]]


async def test_the_exact_search_names_no_meine_ablage_file_the_turn_may_not_draw_on(personal_scope, use):
    from knowledge_layer.browse import exact_search

    use.drawable = set()
    entries = [ScopedCollection(PERSONAL, Shelf.PERSONAL)]

    message, _ = await _round(
        lambda: exact_search(
            entries,
            "Traufhoehe",
            search_config=KnowledgeRetrievalConfig(),
            retriever=None,
            shelf="personal",
            file_name=NOTES,
        ),
        "knowledge_search",
    )

    assert "No file in scope" in message.content and use.asked == []

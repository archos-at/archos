from __future__ import annotations

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry

DOCUMENT = "bbbbbbbb-0000-4000-8000-00000000000b"
V2 = "cccccccc-0000-4000-8000-000000000002"
V3 = "cccccccc-0000-4000-8000-000000000003"
KEY = "Plan.pdf, S. 3"
OLD = "Der Fluchtweg führt über Stiege A."
NEW = "Der Fluchtweg führt über Stiege B."


def _read(text: str, version_id: str | None, number: int | None, tool: str = "read_file") -> SourceEntry:
    return SourceEntry(
        citation_key=KEY,
        chunk_text=text,
        collection="proj_1",
        document_id=DOCUMENT,
        source_type="knowledge_layer",
        tool_name=tool,
        version_id=version_id,
        version_number=number,
        content_hash=f"sha256:{number}" if number else None,
    )


def _held(registry: SourceRegistry) -> dict[str | None, SourceEntry]:
    return {entry.version_id: entry for entry in registry.all_sources()}


def test_two_versions_of_one_page_stay_two_sources_each_with_its_own_text():
    registry = SourceRegistry()
    old = registry.add_passage(_read(OLD, V2, 2))
    new = registry.add_passage(_read(NEW, V3, 3))

    held = _held(registry)
    assert set(held) == {V2, V3}
    assert held[V2].chunk_text == OLD and held[V2].version_number == 2 and held[V2].content_hash == "sha256:2"
    assert held[V3].chunk_text == NEW and held[V3].version_number == 3 and held[V3].content_hash == "sha256:3"
    assert old != new
    assert registry.passage(new).held is held[V3]


def test_the_same_words_in_two_versions_are_two_passages():
    registry = SourceRegistry()
    old = registry.add_passage(_read(OLD, V2, 2))
    new = registry.add_passage(_read(OLD, V3, 3))

    assert old != new
    assert registry.passage(old).held.version_id == V2
    assert registry.passage(new).held.version_id == V3


def test_an_index_hit_first_keeps_no_version_and_the_read_after_it_keeps_its_own():
    registry = SourceRegistry()
    registry.add_passage(_read(OLD, None, None, tool="knowledge_search"))
    registry.add_passage(_read(NEW, V3, 3))

    held = _held(registry)
    assert set(held) == {None, V3}
    assert held[None].chunk_text == OLD and held[None].content_hash is None
    assert held[V3].chunk_text == NEW


def test_a_versioned_read_first_takes_no_unversioned_text_after_it():
    registry = SourceRegistry()
    registry.add_passage(_read(NEW, V3, 3))
    registry.add_passage(_read(OLD, None, None, tool="knowledge_search"))

    held = _held(registry)
    assert held[V3].chunk_text == NEW
    assert held[None].chunk_text == OLD


def test_two_reads_of_one_version_still_merge():
    registry = SourceRegistry()
    registry.add_passage(_read(OLD, V2, 2))
    registry.add_passage(_read(NEW, V2, 2))

    (only,) = registry.all_sources()
    assert only.version_id == V2
    assert OLD in only.chunk_text and NEW in only.chunk_text


def _hit(text: str, content_hash: str) -> SourceEntry:
    return SourceEntry(
        citation_key=KEY,
        chunk_text=text,
        collection="proj_1",
        document_id=DOCUMENT,
        source_type="knowledge_layer",
        tool_name="knowledge_search",
        content_hash=content_hash,
    )


def test_search_hits_of_one_page_indexed_from_two_versions_stay_apart_by_their_hash():
    registry = SourceRegistry()
    old = registry.add_passage(_hit(OLD, "sha256:2"))
    new = registry.add_passage(_hit(OLD, "sha256:3"))

    assert old != new
    assert registry.passage(old).held.content_hash == "sha256:2"
    assert registry.passage(new).held.content_hash == "sha256:3"
    assert registry.passage(new).held.chunk_text == OLD

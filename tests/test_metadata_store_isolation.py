from __future__ import annotations

from agent.knowledge import factory

left_behind: list[object] = []


def test_a_test_that_configures_the_document_metadata_store(tmp_path):
    factory.configure_summary_db(f"sqlite:///{tmp_path / 'summaries.db'}")

    left_behind.append(factory._document_metadata_store)


def test_the_next_test_does_not_read_through_it():
    assert factory._document_metadata_store not in left_behind

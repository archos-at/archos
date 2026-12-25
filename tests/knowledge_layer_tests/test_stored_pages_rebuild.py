from __future__ import annotations

from knowledge_layer.stored_pages import pages_from_chunks


def test_a_chunk_files_under_every_page_of_its_span():
    rows = [("49", "Langer Abschnitt.", {"page_end": "61", "content_type": "text"}), ("62", "Ende.", {})]

    pages = {page.number: page for page in pages_from_chunks(rows)}

    assert sorted(pages) == [*range(49, 62), 62]
    assert pages[59].text == "Langer Abschnitt." and pages[59].content_types == ("text",)


def test_a_chunk_without_page_end_stays_on_its_label():
    assert [page.number for page in pages_from_chunks([("3", "Text.", {"page_end": ""})])] == [3]

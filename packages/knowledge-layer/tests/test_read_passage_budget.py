from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.read_passage.ranges import _MAX_READ_CHARS
from knowledge_layer.read_passage.ranges import _PASSAGE_FRAME_CHARS
from knowledge_layer.read_passage.ranges import _SHARED_HEADER_CHARS
from knowledge_layer.read_passage.ranges import _within_budget


def test_the_budget_counts_what_a_passage_prints_beyond_its_text() -> None:
    chunks = [SimpleNamespace(content="x" * 1000) for _ in range(40)]

    kept, more = _within_budget(chunks, _MAX_READ_CHARS)

    printed = _SHARED_HEADER_CHARS + len(kept) * (1000 + _PASSAGE_FRAME_CHARS)
    assert more
    assert printed <= _MAX_READ_CHARS
    assert printed + 1000 + _PASSAGE_FRAME_CHARS > _MAX_READ_CHARS


def test_one_oversized_passage_is_still_read() -> None:
    kept, more = _within_budget([SimpleNamespace(content="x" * 50_000)], _MAX_READ_CHARS)

    assert len(kept) == 1
    assert not more

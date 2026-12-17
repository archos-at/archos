from __future__ import annotations

from knowledge_layer.search.chunk_noise import drawings_after_text

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


def _chunk(chunk_id: str, score: float, content_type=ContentType.TEXT) -> Chunk:
    return Chunk(
        chunk_id=chunk_id,
        content=f"Inhalt {chunk_id}",
        score=score,
        file_name="doc.pdf",
        page_number=1,
        display_citation="doc.pdf, p.1",
        content_type=content_type,
        metadata={},
    )


def _ids(chunks) -> list[str]:
    return [chunk.chunk_id for chunk in chunks]


class TestADrawingFollowsTheTextThatScoresAsWell:
    def test_it_moves_behind_text_and_tables_that_score_about_as_high(self):
        ordered = drawings_after_text(
            [_chunk("logo", 0.43, ContentType.DRAWING), _chunk("table", 0.41, ContentType.TABLE), _chunk("text", 0.45)]
        )

        assert _ids(ordered) == ["table", "text", "logo"]

    def test_a_question_about_a_drawing_keeps_it_first_when_no_text_scores_as_well(self):
        ordered = drawings_after_text([_chunk("plan", 0.9, ContentType.DRAWING), _chunk("text", 0.5)])

        assert _ids(ordered) == ["plan", "text"]

    def test_it_stays_put_when_it_is_the_only_kind(self):
        ordered = drawings_after_text([_chunk("a", 0.4, ContentType.DRAWING), _chunk("b", 0.4, ContentType.DRAWING)])

        assert _ids(ordered) == ["a", "b"]

    def test_several_drawings_keep_their_order_and_nothing_is_dropped(self):
        ordered = drawings_after_text(
            [
                _chunk("d1", 0.43, ContentType.DRAWING),
                _chunk("d2", 0.42, ContentType.DRAWING),
                _chunk("t1", 0.41),
                _chunk("t2", 0.40),
            ]
        )

        assert _ids(ordered) == ["t1", "t2", "d1", "d2"]

    def test_text_that_scores_clearly_lower_does_not_outrank_a_drawing(self):
        ordered = drawings_after_text([_chunk("plan", 0.7, ContentType.DRAWING), _chunk("text", 0.4)])

        assert _ids(ordered) == ["plan", "text"]

from unittest.mock import MagicMock

import pytest

from agent.knowledge.document_classification import DISCIPLINE_TAGS
from agent.knowledge.document_classification import MAX_TAGS
from agent.knowledge.document_classification import fallback_summary_from_text
from agent.knowledge.document_classification import reconcile_image_tags
from agent.knowledge.document_classification import summarize_document_text


class TestFallbackSummaryFromText:
    def test_whitespace_collapsed_to_single_line(self):
        assert fallback_summary_from_text("line one\n\nline   two\ttab") == "line one line two tab"

    def test_long_text_truncated_with_ellipsis(self):
        text = "word " * 100  # 500 chars
        result = fallback_summary_from_text(text, max_chars=50)
        assert result.endswith("…")
        assert len(result) <= 51
        assert "\n" not in result

    def test_empty_or_none_returns_none(self):
        assert fallback_summary_from_text(None) is None
        assert fallback_summary_from_text("") is None
        assert fallback_summary_from_text("   \n\t ") is None


class TestSummarizeDocumentText:
    def test_llm_exception_returns_none(self):
        llm = MagicMock()
        llm.invoke.side_effect = RuntimeError("boom")
        assert summarize_document_text("text", "f.pdf", llm) is None


class TestReconcileImageTags:
    def test_a_photo_of_a_plan_is_foto_and_floor_plan(self):
        result = reconcile_image_tags(
            ["Grundriss", "Brandschutz", "Schallschutz"], content_type="image", segment_types=["photo"]
        )
        assert result == ["Foto", "Grundriss", "Brandschutz", "Schallschutz"]

    def test_foto_is_not_doubled_when_the_classifier_already_said_it(self):
        result = reconcile_image_tags(["Brandschutz", "Foto"], content_type="image", segment_types=["photo"])
        assert result == ["Foto", "Brandschutz"]

    @pytest.mark.parametrize("tags", [None, []])
    def test_a_photo_with_no_classifier_tags_is_foto(self, tags):
        assert reconcile_image_tags(tags, content_type="image", segment_types=["photo"]) == ["Foto"]

    def test_one_photo_segment_among_many_is_enough(self):
        segments = (kind for kind in ["legend", "photo"])  # a generator, as the adapter passes it
        assert reconcile_image_tags(["Grundriss"], content_type="image", segment_types=segments) == [
            "Foto",
            "Grundriss",
        ]

    @pytest.mark.parametrize("content_type", ["drawing", "chart", None])
    def test_a_non_image_with_a_photo_segment_is_unchanged(self, content_type):
        tags = ["Grundriss", "Brandschutz"]
        assert reconcile_image_tags(tags, content_type=content_type, segment_types=["photo"]) == tags

    def test_an_image_without_a_photo_segment_is_unchanged(self):
        tags = ["Schnitt", "Brandschutz"]
        assert reconcile_image_tags(tags, content_type="image", segment_types=["legend"]) == tags

    def test_the_result_is_capped_at_max_tags(self):
        result = reconcile_image_tags(list(DISCIPLINE_TAGS), content_type="image", segment_types=["photo"])
        assert len(result) == MAX_TAGS
        assert result == ["Foto", *DISCIPLINE_TAGS[: MAX_TAGS - 1]]

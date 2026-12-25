from agent.knowledge.document_classification import fallback_summary_from_text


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

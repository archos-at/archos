from urllib.parse import urlparse

from agent.core.markers import detect_and_strip_confidence_marker
from agent.core.markers import surface_answer_confidence


class TestDetectAndStripConfidenceMarker:
    def test_high_marker_on_own_final_line(self):
        content = "OIB-Richtlinie 2 regelt den Brandschutz [1].\n\n[CONFIDENCE:high]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped
        assert stripped == "OIB-Richtlinie 2 regelt den Brandschutz [1]."
        assert not stripped.endswith("\n")

    def test_medium_and_low_values(self):
        for value in ("medium", "low"):
            stripped, level, _reason = detect_and_strip_confidence_marker(f"Answer.\n[CONFIDENCE:{value}]")
            assert level == value
            assert "[CONFIDENCE" not in stripped

    def test_case_insensitive_and_whitespace_tolerant(self):
        stripped, level, _reason = detect_and_strip_confidence_marker("Answer.\n[confidence: HIGH ]")
        assert level == "high"
        assert "[confidence" not in stripped.lower()

    def test_absent_marker(self):
        content = "A perfectly adequate answer with references [1]."
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert stripped == content

    def test_malformed_value_stripped_but_no_signal(self):
        content = "Answer.\n[CONFIDENCE:certain]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert "[CONFIDENCE" not in stripped
        assert stripped == "Answer."

    def test_empty_value_stripped_but_no_signal(self):
        stripped, level, _reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:]")
        assert level is None
        assert "[CONFIDENCE" not in stripped

    def test_last_valid_marker_wins(self):
        content = "Answer.\n[CONFIDENCE:low]\n[CONFIDENCE:high]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped

    def test_marker_quoted_above_tail_region_is_untouched(self):
        content = (
            "The answer contract asks me to end with [CONFIDENCE:high] or similar.\n"
            "In this case I am confident in the finding below.\n"
            "OIB-Richtlinie 2 regelt den Brandschutz.\n"
            "Sie gilt für Gebäude über 22 Metern.\n"
            "Details siehe Quelle [1]."
        )
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert "[CONFIDENCE:high]" in stripped
        assert stripped == content

    def test_marker_in_tail_after_references_detected(self):
        content = (
            "OIB-Richtlinie 2 regelt den Brandschutz [1].\n\n"
            "**References:**\n"
            "- [1] Example - https://example.com\n"
            "[CONFIDENCE:high]"
        )
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped
        assert urlparse(stripped.split()[-1]).hostname == "example.com"

    def test_non_str_content_unchanged(self):
        content = [{"type": "text", "text": "structured content"}]
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert stripped is content


class TestConfidenceMarkerReason:
    def test_reason_parsed_and_marker_stripped(self):
        content = "OIB 2 [1].\n[CONFIDENCE:high | Direkt durch OIB-RL 2 belegt]"
        stripped, level, reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert reason == "Direkt durch OIB-RL 2 belegt"
        assert stripped == "OIB 2 [1]."

    def test_no_reason_yields_none(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:medium]")
        assert level == "medium"
        assert reason is None

    def test_reason_whitespace_only_yields_none(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:low |  ]")
        assert level == "low"
        assert reason is None

    def test_reason_keeps_content_after_first_separator(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:low | a | b]")
        assert level == "low"
        assert reason == "a | b"

    def test_reason_capped_at_300_chars(self):
        long_reason = "x" * 400
        _stripped, level, reason = detect_and_strip_confidence_marker(f"Answer.\n[CONFIDENCE:high | {long_reason}]")
        assert level == "high"
        assert reason == "x" * 300

    def test_invalid_level_discards_reason(self):
        stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:certain | whatever]")
        assert level is None
        assert reason is None
        assert "[CONFIDENCE" not in stripped

    def test_last_valid_marker_wins_with_reason(self):
        content = "Answer.\n[CONFIDENCE:low | erster Grund]\n[CONFIDENCE:high | zweiter Grund]"
        _stripped, level, reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert reason == "zweiter Grund"

    def test_reason_survives_case_insensitive_marker(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[confidence: HIGH | Grund]")
        assert level == "high"
        assert reason == "Grund"


class TestSurfaceAnswerConfidence:
    def test_none_self_report_surfaces_nothing(self):
        assert surface_answer_confidence(None, True) is None
        assert surface_answer_confidence(None, False) is None

    def test_grounded_answer_surfaces_verbatim(self):
        assert surface_answer_confidence("high", True) == "high"
        assert surface_answer_confidence("medium", True) == "medium"
        assert surface_answer_confidence("low", True) == "low"

    def test_ungrounded_answer_capped_to_low(self):
        assert surface_answer_confidence("high", False) == "low"
        assert surface_answer_confidence("medium", False) == "low"
        assert surface_answer_confidence("low", False) == "low"


from agent.core.markers import OPEN_POINT_GATE  # noqa: E402
from agent.core.markers import held_to  # noqa: E402
from agent.core.markers import inline_gates  # noqa: E402


def _gates(*, quotes_verified=True, citation_grounded=False, law_unsettled=False):
    return inline_gates(
        quotes_verified=quotes_verified, citation_grounded=citation_grounded, law_unsettled=law_unsettled
    )


def test_the_law_gate_holds_a_checked_high_to_medium_and_names_itself():
    assert held_to("high", _gates(law_unsettled=True)) == ("medium", "law_unsettled")
    assert held_to("low", _gates(law_unsettled=True)) == ("low", None)
    assert held_to("high", _gates(quotes_verified=False, law_unsettled=True)) == ("low", "quote_unverified")


def test_a_quote_no_passage_holds_caps_at_medium_under_a_verified_citation_and_low_without():
    assert held_to("high", _gates(quotes_verified=False, citation_grounded=True)) == ("medium", "quote_unverified")
    assert held_to("high", _gates(quotes_verified=False)) == ("low", "quote_unverified")


def test_an_open_point_holds_a_checked_high_at_medium_and_names_itself():
    assert held_to("high", (OPEN_POINT_GATE,)) == ("medium", "open_point")
    assert held_to("low", (OPEN_POINT_GATE,)) == ("low", None)


def test_the_gates_speak_first():
    assert held_to("high", (*_gates(law_unsettled=True), OPEN_POINT_GATE)) == ("medium", "law_unsettled")
    assert held_to("high", (*_gates(quotes_verified=False, citation_grounded=True), OPEN_POINT_GATE)) == (
        "medium",
        "quote_unverified",
    )


def test_no_gate_keeps_the_checked_level():
    assert held_to("high", _gates()) == ("high", None)

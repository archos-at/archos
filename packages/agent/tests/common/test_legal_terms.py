from agent.common.legal_terms import extract_exact_terms


class TestParagraphReferences:
    def test_space_separated(self):
        assert extract_exact_terms("Was sagt § 3 zur Bauweise?") == ["§ 3"]

    def test_trailing_punctuation(self):
        assert extract_exact_terms("Gemäß §3. gilt Folgendes") == ["§ 3"]
        assert extract_exact_terms("Gemäß § 5, gilt dies") == ["§ 5"]

    def test_dotted_number(self):
        assert extract_exact_terms("§ 12.1 OIB") == ["§ 12.1", "OIB"]

    def test_letter_suffix(self):
        assert extract_exact_terms("§ 3a") == ["§ 3a"]

    def test_multiple(self):
        assert extract_exact_terms("§ 3 und §4 vergleichen") == ["§ 3", "§ 4"]

    def test_lone_paragraph_sign_ignored(self):
        assert extract_exact_terms("Das § Symbol allein") == []


class TestOibGuidelineReferences:
    def test_basic(self):
        assert extract_exact_terms("Was fordert OIB-Richtlinie 2?") == ["OIB-Richtlinie 2"]

    def test_without_number_falls_back_to_allcaps(self):
        assert extract_exact_terms("die OIB-Richtlinie allgemein") == []

    def test_trailing_period_on_number(self):
        assert extract_exact_terms("Laut OIB-Richtlinie 4. sind") == ["OIB-Richtlinie 4"]


class TestQuotedPhrases:
    def test_double_quotes(self):
        assert extract_exact_terms('Suche nach "Fluchtweg Breite" im Dokument') == ["Fluchtweg Breite"]

    def test_unclosed_quote_ignored(self):
        assert extract_exact_terms('Ein "offenes Zitat') == []


class TestAllcapsTokens:
    def test_basic(self):
        assert extract_exact_terms("Was ist die OIB?") == ["OIB"]

    def test_below_threshold_ignored(self):
        assert extract_exact_terms("AB und CD") == []

    def test_threshold_boundary(self):
        assert extract_exact_terms("ABC ab") == ["ABC"]

    def test_with_digits(self):
        assert extract_exact_terms("Die ÖNORM B1800 gilt") == ["ÖNORM", "B1800"]

    def test_mixed_case_ignored(self):
        assert extract_exact_terms("Richtlinie und Gesetz") == []


class TestCaseInsensitiveIdentifiers:
    def test_bare_lowercase_matches_uppercase(self):
        assert extract_exact_terms("oib 2") == extract_exact_terms("OIB 2") == ["OIB"]

    def test_bare_lowercase_acronym_without_shape_stays_silent(self):
        assert extract_exact_terms("was ist oib") == []


class TestStopwordProbe:
    def test_sentence_probe_yields_zero_terms(self):
        assert extract_exact_terms("was weißt du über die und der") == []


class TestOrderingDedupAndCap:
    def test_order_of_first_appearance(self):
        assert extract_exact_terms("ABC dann § 5 dann XYZ") == ["ABC", "§ 5", "XYZ"]

    def test_dedup(self):
        assert extract_exact_terms("§ 3 und nochmal § 3 und §3") == ["§ 3"]

    def test_default_cap_of_three(self):
        assert extract_exact_terms("ABC DEF GHI JKL") == ["ABC", "DEF", "GHI"]

    def test_zero_and_negative_cap(self):
        assert extract_exact_terms("§ 3", max_terms=0) == []
        assert extract_exact_terms("§ 3", max_terms=-1) == []


class TestMixedQueries:
    def test_all_categories(self):
        query = 'Gemäß § 3 der OIB-Richtlinie 1 und "ausreichende Breite" der ÖNORM'
        assert extract_exact_terms(query) == ["§ 3", "OIB-Richtlinie 1", "ausreichende Breite"]

    def test_quoted_phrase_consumes_inner_terms(self):
        assert extract_exact_terms('"§ 3 OIB" suchen') == ["§ 3 OIB"]

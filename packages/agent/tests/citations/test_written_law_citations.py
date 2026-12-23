import pytest

from agent.citations.entries import SourceEntry
from agent.citations.extraction import extract_sources_from_tool_result
from agent.citations.registry import SourceRegistry
from agent.citations.verification import verify_citations
from agent.common.data_sources import source_id_for_call

NBSP = " "
WEB_URL = "https://www.wien.gv.at/wohnen/bauantraege-formulare"


def _hit(number: int, work: str, locus: str, text: str) -> str:
    return (
        f"## {work}\nDokumentart: law — Gesetz / Bauordnung\nShelf: base\n\n"
        f"### [{number}] {locus} · `{work}, {locus}`\n<document_content>\n{text}\n</document_content>\n"
    )


def _law_lookup(*hits: str) -> str:
    return f"Found {len(hits)} passages in 1 document, best first:\n\n" + "\n".join(hits)


@pytest.fixture
def registry() -> SourceRegistry:
    registry = SourceRegistry()
    result = _law_lookup(
        _hit(1, "Bauordnung für Wien", "§ 63", "§ 63. (1) Einreichunterlagen: a) Baupläne ..."),
        _hit(2, "Bauordnung für Wien", "§ 64", "§ 64. (1) Die Baupläne haben zu enthalten ..."),
        _hit(3, "Wiener Bautechnikverordnung 2023", "§ 1", "§ 1. Den bautechnischen Vorschriften ..."),
        _hit(4, "Wiener Bautechnikverordnung 2023", "§ 2", "§ 2. Von den Richtlinien kann abgewichen werden."),
    )
    for entry in extract_sources_from_tool_result("law_lookup", result, source_id=source_id_for_call("law_lookup")):
        registry.add(entry)
    registry.add(
        SourceEntry(
            url=WEB_URL,
            title="Formulare Bauansuchen - Stadt Wien",
            source_type="generic",
            tool_name="web_search",
        )
    )
    return registry


def _verify(text: str, registry: SourceRegistry):
    return verify_citations(text, registry, drop_unresolved=True, check_locus=True)


def _keys(result) -> list[str | None]:
    return [citation["citation_key"] or citation["url"] for citation in result.valid_citations]


class TestTheLawRecordOutranksTheWeb:
    def test_a_law_key_typeset_with_a_non_breaking_space_is_kept_beside_the_web_page(self, registry):
        result = _verify(
            f"Baupläne [1] nach §{NBSP}64 [2]; die Formulare hat die Stadt Wien [3].\n\n**Quellen:**\n"
            f"- [1] Bauordnung für Wien, §{NBSP}63\n- [2] Bauordnung für Wien, §{NBSP}64\n"
            f"- [3] Stadt Wien, Formulare - {WEB_URL}",
            registry,
        )
        assert _keys(result) == ["Bauordnung für Wien, § 63", "Bauordnung für Wien, § 64", WEB_URL]
        assert result.removed_citations == []

    @pytest.mark.parametrize("space", [" ", " ", " "])
    def test_every_typeset_space_reads_as_a_space(self, registry, space):
        result = _verify(f"Baupläne [1].\n\n## Quellen\n- [1] Bauordnung für Wien, §{space}63", registry)
        assert _keys(result) == ["Bauordnung für Wien, § 63"]


class TestAWrittenSourceLabelIsRepairedOrRefused:
    def test_a_label_a_retrieved_source_backs_becomes_a_numbered_citation(self, registry):
        result = _verify(
            "Die Baupläne sind vorzulegen. [Bauordnung für Wien, § 63]\n\n**Quellen:**\n"
            "- [Bauordnung für Wien, § 63] Bauordnung für Wien, § 63, konsolidierte Fassung, RIS.",
            registry,
        )
        assert _keys(result) == ["Bauordnung für Wien, § 63"]
        assert "Die Baupläne sind vorzulegen. [1]" in result.verified_report
        assert "[Bauordnung für Wien, § 63]" not in result.verified_report

    def test_a_label_no_retrieved_source_backs_is_removed_from_the_prose_and_the_sources(self, registry):
        label = "Wiener Bautechnikverordnung 2023 – WBTV 2023; Änderung"
        result = _verify(
            f"Die Richtlinie gilt seit 15. Juli 2026. [{label}]\n\n**Quellen:**\n"
            f"- [{label}] LGBl. für Wien Nr. 26/2026, Art. I und II, RIS",
            registry,
        )
        assert result.valid_citations == []
        assert [citation["reason"] for citation in result.removed_citations] == ["unverifiable"]
        assert label not in result.verified_report
        assert result.verified_report.startswith("Die Richtlinie gilt seit 15. Juli 2026.")

    def test_a_label_takes_the_number_after_the_written_ones(self, registry):
        result = _verify(
            "Baupläne [1]. Abweichung zulässig. [Wiener Bautechnikverordnung 2023, § 2]\n\n**Quellen:**\n"
            "- [1] Bauordnung für Wien, § 63\n- [Wiener Bautechnikverordnung 2023, § 2] RIS",
            registry,
        )
        assert _keys(result) == ["Bauordnung für Wien, § 63", "Wiener Bautechnikverordnung 2023, § 2"]
        assert "Abweichung zulässig. [2]" in result.verified_report

    @pytest.mark.parametrize(
        "line",
        [
            "- [Stadt Wien](https://www.wien.gv.at/) – Formulare",
            "- [x] erledigt",
            "- [^1] Fußnote",
        ],
    )
    def test_a_link_a_checkbox_or_a_footnote_is_no_label(self, line):
        from agent.citations.labelled_sources import number_labelled_sources

        text = f"Text.\n\n**Quellen:**\n{line}"
        assert number_labelled_sources(text) == text

    def test_a_bracket_inside_code_is_left_alone(self):
        from agent.citations.labelled_sources import number_labelled_sources

        text = "`a[Bauordnung]` und [Bauordnung]\n\n**Quellen:**\n- [Bauordnung] Bauordnung für Wien, § 63"
        assert number_labelled_sources(text).startswith("`a[Bauordnung]` und [1]\n")


def test_label_numbering_respects_ordered_items_repeats_nbsp_and_code():
    from agent.citations.labelled_sources import number_labelled_sources

    text = (
        "Siehe [Bauordnung für Wien, §\u00a063] und [Bauordnung für Wien, § 63].\n\n"
        "**Quellen:**\n"
        "1. Erste Quelle - https://example.org/a\n"
        "- [Bauordnung für Wien, § 63]\n"
        "- [Bauordnung für Wien, § 63]\n"
        "```\n- [Beispiel] im Code\n```"
    )
    out = number_labelled_sources(text)

    assert "Siehe [2] und [2]." in out
    assert "- [2] Bauordnung für Wien, § 63\n- [3] Bauordnung für Wien, § 63" in out
    assert "- [Beispiel] im Code" in out


def test_a_shortened_source_line_does_not_shift_the_fenced_code_after_it():
    from agent.citations.labelled_sources import number_labelled_sources

    out = number_labelled_sources("**Quellen:**\n- [Example] Example\n```\n- [Example] example\n```")

    assert out.endswith("```\n- [Example] example\n```")


STYRIAN_ORDINANCE = "Steiermärkische Bautechnikverordnung 2020 – StBTV 2020"
VIENNESE_ORDINANCE_2020 = "Wiener Bautechnikverordnung 2020 – WBTV 2020"


def _ris_hit(number: int, work: str, locus: str | None, state: str = "Wien") -> str:
    version = "2020-09-01" if state == "Steiermark" else "2020-02-01"
    printed = f"{locus} · " if locus else ""
    key = f"{work}, {locus} (Fassung {version})" if locus else f"{work} (Fassung {version})"
    return (
        f"## {work}\nDokumentart: law — Gesetz / Bauordnung\nShelf: base\n\n"
        f"### [{number}] {printed}`{key}`\n<document_content>\n{work}\n</document_content>\n"
    )


def _registry_of(*hits: str) -> SourceRegistry:
    registry = SourceRegistry()
    found = extract_sources_from_tool_result(
        "law_lookup", _law_lookup(*hits), source_id=source_id_for_call("law_lookup")
    )
    for entry in found:
        registry.add(entry)
    return registry


class TestALawLineWrittenInTheReadersWordsResolves:
    def test_the_styrian_ordinance_resolves_to_the_paragraph_its_locus_names(self):
        registry = _registry_of(
            _ris_hit(1, STYRIAN_ORDINANCE, "§ 1 Abs 1", "Steiermark"),
            _ris_hit(2, STYRIAN_ORDINANCE, "§ 1", "Steiermark"),
        )
        result = _verify(
            "In der Steiermark gilt die Ausgabe April 2019. [1]\n\n**Quellen:**\n"
            "- [1] Steiermärkische Bautechnikverordnung 2020, § 1 Abs. 1, Fassung vom 1. September 2020.",
            registry,
        )
        assert _keys(result) == [f"{STYRIAN_ORDINANCE}, § 1 Abs 1 (Fassung 2020-09-01)"]
        assert "Ausgabe April 2019. [1]" in result.verified_report

    def test_the_viennese_ordinance_resolves_by_its_title_without_the_short_name(self):
        registry = _registry_of(_ris_hit(1, VIENNESE_ORDINANCE_2020, "§ 1"))
        result = _verify(
            "Verbindlich durch § 1 der Wiener Bautechnikverordnung 2020. [1]\n\n**Quellen:**\n"
            "- [1] Wiener Bautechnikverordnung 2020, § 1, Fassung vom 01.02.2020",
            registry,
        )
        assert _keys(result) == [f"{VIENNESE_ORDINANCE_2020}, § 1 (Fassung 2020-02-01)"]

    def test_a_line_naming_a_paragraph_and_an_annex_resolves_to_the_paragraph_read(self):
        registry = _registry_of(_ris_hit(1, VIENNESE_ORDINANCE_2020, "§ 1"), _ris_hit(2, VIENNESE_ORDINANCE_2020, None))
        result = _verify(
            "Verbindlich durch § 1 und Anlage 5. [1]\n\n**Quellen:**\n\n- [1] Wiener Bautechnikverordnung 2020, "
            "§ 1 und Anlage 5, Fassung vom 01.02.2020, LGBl. für Wien Nr. 4/2020.",
            registry,
        )
        assert _keys(result) == [f"{VIENNESE_ORDINANCE_2020}, § 1 (Fassung 2020-02-01)"]

    @pytest.mark.parametrize("locus", ["§ 10", "§ 12"])
    def test_a_paragraph_the_lookup_did_not_return_is_not_taken_for_another(self, locus):
        registry = _registry_of(
            _ris_hit(1, STYRIAN_ORDINANCE, "§ 1", "Steiermark"), _ris_hit(2, STYRIAN_ORDINANCE, "§ 2", "Steiermark")
        )
        result = _verify(
            f"Text. [1]\n\n**Quellen:**\n- [1] Steiermärkische Bautechnikverordnung 2020, {locus}", registry
        )
        assert result.valid_citations == []

    @pytest.mark.parametrize(
        ("written", "found"),
        [
            ("§ 63", ["§ 63 Abs 1"]),
            ("§ 63, Fassung vom 01.02.2020", ["§ 63 Abs 1"]),
            ("§ 63 Abs. 1", ["§ 63 Abs 1"]),
            ("§ 63 Abs. 3", []),
            ("§ 6", []),
        ],
    )
    def test_a_line_naming_the_whole_section_resolves_to_the_part_of_it_that_was_read(self, written, found):
        registry = _registry_of(
            _ris_hit(1, "Bauordnung für Wien", "§ 63 Abs 1"), _ris_hit(2, "Bauordnung für Wien", "§ 64")
        )
        result = _verify(
            f"Baupläne sind vorzulegen. [1]\n\n**Quellen:**\n- [1] Bauordnung für Wien, {written}", registry
        )
        assert _keys(result) == [f"Bauordnung für Wien, {locus} (Fassung 2020-02-01)" for locus in found]


SALZBURG_KEY = "Salzburger Bautechnikverordnung, § 1 (Fassung 2026-09-01)"


class TestAnInlineCitationWrittenAsTheSourceKey:
    def test_resolves_to_the_unnumbered_source_line_that_names_the_same_law(self):
        hit = _ris_hit(1, "Salzburger Bautechnikverordnung", "§ 1", "Salzburg")
        registry = _registry_of(hit.replace("2020-02-01", "2026-09-01"))
        result = _verify(
            f"In Salzburg gelten seit 1. September 2026 folgende Ausgaben: [{SALZBURG_KEY}]\n\n**Quellen:**\n"
            "- Salzburger Bautechnikverordnung, § 1, Fassung vom 1. September 2026, RIS-Dokument LSB40031515.",
            registry,
        )
        assert _keys(result) == [SALZBURG_KEY]
        assert "folgende Ausgaben: [1]" in result.verified_report

    def test_a_bracketed_aside_with_no_source_line_stays_as_written(self):
        from agent.citations.labelled_sources import number_labelled_sources

        text = "Er schrieb [sic] die Zahl.\n\n**Quellen:**\n- Bauordnung für Wien, § 63"
        assert number_labelled_sources(text) == text

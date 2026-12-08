from __future__ import annotations

import pytest
from knowledge_layer.search import text_quality

GERMAN = (
    "Gemäß § 70 der Bauordnung für Wien wird die Bewilligung unter folgenden Auflagen erteilt: "
    "Die Fluchtwege im Erdgeschoß sind mit einer lichten Breite von mindestens 1,20 m auszuführen. "
    "Die Außenwände müssen der Feuerwiderstandsklasse REI 90 entsprechen. Größere Öffnungen in der "
    "Brandwand sind unzulässig; Türen sind selbstschließend in EI2 30-C auszuführen."
)


class TestTextQuality:
    def test_clean_german_is_not_garbled(self):
        quality = text_quality(GERMAN)
        assert not quality.garbled
        assert quality.cid_share == 0 and quality.mojibake_share == 0

    def test_a_cid_run_is_garbled(self):
        assert text_quality("(cid:37)(cid:68)(cid:88)" * 30).garbled

    def test_a_few_cid_tokens_in_real_text_are_not(self):
        assert not text_quality(GERMAN + " (cid:3) ").garbled

    def test_mojibake_is_garbled(self):
        mojibake = GERMAN.encode("utf-8").decode("cp1252", errors="replace")
        assert "Ã¤" in mojibake
        assert text_quality(mojibake).garbled

    def test_glyph_ids_shifted_into_letters_are_garbled(self):
        shifted = "".join(chr(ord(ch) - 29) if ch.isalpha() and ch.isascii() else ch for ch in GERMAN)
        assert text_quality(shifted).garbled

    def test_replacement_characters_are_garbled(self):
        assert text_quality("�" * 10 + GERMAN[:200]).garbled

    def test_a_page_of_numbers_is_not_garbled(self):
        assert not text_quality("1,20 2,40 3,60 | 4.800,00 € | 12,5 % " * 10).garbled

    def test_short_text_is_not_judged(self):
        assert not text_quality("(cid:3)(cid:4)").garbled

    def test_a_list_with_unmapped_bullets_is_not_garbled(self):
        items = [
            "Brandabschnitte gemäß OIB-Richtlinie 2 ausbilden",
            "Fluchtweglänge höchstens 40 m",
            "Türen in EI2 30-C selbstschließend",
            "Rauchabzug im Stiegenhaus vorsehen",
        ] * 3
        listing = "Auflagen:\n" + "\n".join(f"(cid:120) {item}" for item in items)
        quality = text_quality(listing)
        assert not quality.garbled
        assert quality.cid_share == pytest.approx(12 / quality.chars)

    def test_a_list_with_symbol_font_bullets_is_not_garbled(self):
        items = ["Fluchtweg 1,20 m", "REI 90", "EI2 30-C", "Rauchmelder je Raum"] * 6
        listing = "\n".join(f"\uf0b7 {item}" for item in items)
        assert not text_quality(listing).garbled

    def test_private_use_glyphs_inside_words_are_still_garbled(self):
        scrambled = "".join("\ue012" if index % 12 == 0 else ch for index, ch in enumerate(GERMAN))
        assert text_quality(scrambled).garbled

from types import SimpleNamespace

from knowledge_layer.read_passage.cursor import _coerce_page
from knowledge_layer.read_passage.suggestions import _suggestion_names
from knowledge_layer.read_passage.suggestions import _unknown_document_message
from knowledge_layer.read_passage.targets import _document_names


def _doc(file_name: str, display_title: str | None = None) -> SimpleNamespace:
    return SimpleNamespace(file_name=file_name, display_title=display_title)


def _names(document: SimpleNamespace) -> set[str]:
    return {name.strip().casefold() for name in _document_names(document)}


class TestTheNamesOfADocument:
    def test_exact_and_case_insensitive_names_resolve(self):
        doc = _doc("oib-rl_2_ausgabe_mai_2023.pdf")

        assert "oib-rl_2_ausgabe_mai_2023.pdf" in _names(doc)
        assert "OIB-RL_2_AUSGABE_MAI_2023.PDF".casefold() in _names(doc)

    def test_a_fragment_is_not_a_match(self):
        doc = _doc("oib-rl_2_ausgabe_mai_2023.pdf")

        assert "oib-rl_2.pdf" not in _names(doc)
        assert "oib-richtlinie 2" in _names(doc)
        assert "oib-richtlinie 2" not in _names(_doc("oib-rl_2.3_ausgabe_mai_2023.pdf"))


class TestSuggestions:
    def test_a_typo_suggests_the_file(self):
        docs = [_doc("oib-rl_2_ausgabe_mai_2023.pdf"), _doc("EG_Grundriss.pdf")]

        assert _suggestion_names("oib-rl_2_ausgabe_mai_20233.pdf", docs) == ["oib-rl_2_ausgabe_mai_2023.pdf"]

    def test_at_most_three_guesses(self):
        docs = [_doc(f"bericht_{index}.pdf") for index in range(6)]

        assert len(_suggestion_names("bericht.pdf", docs)) <= 3

    def test_every_guess_is_verbatim_usable(self):
        docs = [_doc("oib-rl_2_ausgabe_mai_2023.pdf"), _doc("Brandschutzkonzept.pdf")]
        guesses = _suggestion_names("oib-rl_2_ausgabe_mai_20203.pdf", docs) + _suggestion_names(
            "Brandschutzkonzeptt.pdf", docs
        )

        assert guesses
        for guess in guesses:
            folded = guess.strip().casefold()
            assert any(folded in _names(doc) for doc in docs), f"{guess!r} resolves to nothing in scope"

    def test_scope_restricted(self):
        in_scope = [_doc("Fremder_Bericht.pdf")]
        out_of_scope = _doc("Fremder_Bericht Kopie.pdf")

        unscoped = _suggestion_names("Fremder_Bericht Kopie.pdf", in_scope + [out_of_scope])
        assert unscoped[0] == "Fremder_Bericht Kopie.pdf"
        assert "Fremder_Bericht Kopie.pdf" not in _suggestion_names("Fremder_Bericht Kopie.pdf", in_scope)

    def test_nothing_close_means_no_guesses(self):
        docs = [_doc("oib-rl_2_ausgabe_mai_2023.pdf")]

        assert _suggestion_names("xyz-voellig-fremd-12345", docs) == []


class TestRefusalMessage:
    def test_guesses_are_appended_and_labelled_verbatim(self):
        message = _unknown_document_message("oib-rl_2_ausgabe_mai_20233.pdf", 4, ["oib-rl_2_ausgabe_mai_2023.pdf"])

        assert "No document in scope is named" in message
        assert "- oib-rl_2_ausgabe_mai_2023.pdf" in message
        assert "verbatim" in message

    def test_truncation_names_the_further_count(self):
        guesses = [f"bericht_{index}.pdf" for index in range(5)]
        message = _unknown_document_message("bericht.pdf", 6, guesses)

        assert "- bericht_0.pdf" in message
        assert "+2 more candidate(s)" in message

    def test_zero_readable_documents_points_at_the_inventory(self):
        message = _unknown_document_message("irgendwas.pdf", 0, [])

        assert "No document in scope is named" in message
        assert "inventory" in message
        assert "knowledge_search" in message
        assert "Did you mean" not in message


class TestCoercePage:
    def test_empty_string_means_omitted(self):
        assert _coerce_page("") is None
        assert _coerce_page("   ") is None
        assert _coerce_page(None) is None

    def test_numeric_strings_coerce(self):
        assert _coerce_page("12") == 12
        assert _coerce_page(" 7 ") == 7

    def test_garbage_means_omitted_not_crash(self):
        assert _coerce_page("abc") is None

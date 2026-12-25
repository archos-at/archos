import json
from unittest.mock import patch

import httpx
import pytest

from agent.common import decisions
from agent.knowledge import document_classification
from agent.knowledge.document_classification import DISCIPLINE_TAGS
from agent.knowledge.document_classification import DOCUMENT_TYPE_TAGS
from agent.knowledge.document_classification import decide_document_tags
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


def _decision(type_choice: str, type_probabilities: dict, disciplines: dict[int, float]) -> dict:
    answers = {"type": {"type": "choice", "choice": type_choice, "probabilities": type_probabilities}}
    for index in range(len(DISCIPLINE_TAGS)):
        answers[f"discipline_{index}"] = {"type": "noul", "noul": disciplines.get(index, 0.05)}
    return answers


@pytest.fixture
def endpoint(monkeypatch):
    decisions.reset_breaker()
    monkeypatch.delenv(decisions.ENABLED_ENV, raising=False)
    seen: dict = {}

    def install(answers: dict | None, status: int = 200):
        def handler(request: httpx.Request) -> httpx.Response:
            seen["body"] = json.loads(request.content)
            if answers is None:
                return httpx.Response(status)
            return httpx.Response(status, json={"answers": answers, "usage": {"input_tokens": 400, "cost": 0.00005}})

        return patch.object(httpx, "AsyncHTTPTransport", return_value=httpx.MockTransport(handler))

    endpoint_value = decisions._Endpoint(url="https://openrouter.ai/api/alpha/decisions", api_key="k", model="m")
    with patch.object(decisions, "_resolve_endpoint_blocking", return_value=(endpoint_value, None)):
        yield install, seen
    decisions.reset_breaker()


class TestTagsAreDecided:
    def test_the_questions_are_the_vocabulary(self):
        questions = document_classification.tag_questions()
        assert list(questions["type"]["criteria"]) == list(DOCUMENT_TYPE_TAGS)
        assert [k for k in questions if k.startswith("discipline_")] == [
            f"discipline_{i}" for i in range(len(DISCIPLINE_TAGS))
        ]

    def test_the_type_comes_first_then_the_sure_disciplines(self, endpoint):
        install, seen = endpoint
        with install(_decision("Gutachten", {"Gutachten": 0.9}, {4: 0.52, 5: 0.96})):
            tags = decide_document_tags("Bauphysikalisches Gutachten …", "bp.pdf")
        assert tags == ["Gutachten", "Energieeinsparung/Wärmeschutz"]
        assert seen["body"]["state"]["file_name"] == "bp.pdf"

    def test_an_unsure_type_is_no_decision(self, endpoint):
        install, _ = endpoint
        with install(_decision("Bebauungsplan", {"Bebauungsplan": 0.55, "Flächenwidmungsplan": 0.45}, {})):
            assert decide_document_tags("Plandokument …", "pd.pdf") is None

    def test_one_type_only(self, endpoint):
        install, _ = endpoint
        with install(_decision("Sonstiges", {"Sonstiges": 0.85, "Vertrag": 0.15}, {})):
            assert decide_document_tags("Protokoll …", "p.pdf") == ["Sonstiges"]

    def test_at_most_three_disciplines_most_likely_first(self, endpoint):
        install, _ = endpoint
        with install(_decision("Gutachten", {"Gutachten": 1.0}, {0: 0.82, 1: 0.95, 2: 0.7, 3: 0.9, 4: 0.85})):
            tags = decide_document_tags("…", "g.pdf")
        assert tags == ["Gutachten", "Brandschutz", "Nutzungssicherheit/Barrierefreiheit", "Schallschutz"]

    def test_a_failed_decision_tags_nothing(self, endpoint):
        install, _ = endpoint
        with install(None, status=503):
            assert decide_document_tags("text", "f.pdf") is None

    def test_an_answer_outside_the_vocabulary_is_no_decision(self, endpoint):
        install, _ = endpoint
        with install(_decision("Feuerschutz", {"Feuerschutz": 1.0}, {})):
            assert decide_document_tags("text", "f.pdf") is None

    def test_correspondence_is_a_type_the_decision_offers_and_keeps(self, endpoint):
        install, seen = endpoint
        with install(_decision("correspondence", {"correspondence": 0.93, "Sonstiges": 0.07}, {})):
            tags = decide_document_tags("Sehr geehrte Frau Rainer, …", "AW_Termin.eml")
        assert tags == ["correspondence"]
        criteria = seen["body"]["questions"]["type"]["criteria"]
        assert "letter or e-mail exchanged between parties" in criteria["correspondence"]
        assert "letter" not in criteria["Sonstiges"]

    def test_empty_text_asks_nothing(self, endpoint):
        install, seen = endpoint
        with install(_decision("Foto", {"Foto": 1.0}, {})):
            assert decide_document_tags("   ", "f.pdf") is None
        assert "body" not in seen


class TestTheDokumentartIsSuggested:
    def _answer(self, chosen: str, p: float) -> dict:
        return {"doc_class": {"type": "choice", "choice": chosen, "probabilities": {chosen: p}}}

    def test_the_options_are_the_vocabulary(self, endpoint):
        install, seen = endpoint
        with install(self._answer("law", 1.0)):
            assert document_classification.suggest_doc_class("Bauordnung für Wien …", "BO.pdf") == "law"
        assert list(seen["body"]["questions"]["doc_class"]["criteria"]) == list(
            document_classification.DOCUMENT_CLASSES
        )

    @pytest.mark.parametrize(("chosen", "p"), [("other", 1.0), ("law", 0.6), ("erfunden", 1.0)])
    def test_nothing_is_offered_for_the_default_an_unsure_pick_or_an_unknown_one(self, endpoint, chosen, p):
        install, _ = endpoint
        with install(self._answer(chosen, p)):
            assert document_classification.suggest_doc_class("text", "f.pdf") is None

    def test_no_decision_offers_nothing(self, endpoint):
        install, _ = endpoint
        with install(None, status=503):
            assert document_classification.suggest_doc_class("text", "f.pdf") is None

from __future__ import annotations

import json
from unittest.mock import MagicMock

import pytest
from langchain_core.messages import AIMessage

from agent.knowledge.document_classification import ALLOWED_TAGS
from agent.knowledge.document_classification import CLASSIFY_MAX_INPUT_CHARS
from agent.knowledge.document_classification import MAX_TOPIC_VOCABULARY
from agent.knowledge.document_classification import parse_topics
from agent.knowledge.document_classification import suggest_topics


def _topics_json(*items: tuple[str, float]) -> str:
    return json.dumps([{"thema": term, "sicherheit": confidence} for term, confidence in items], ensure_ascii=False)


def _llm(content: str) -> MagicMock:
    llm = MagicMock()
    llm.invoke.return_value = AIMessage(content=content)
    return llm


class TestParseTopics:
    def test_a_confident_reply_keeps_the_model_order(self):
        reply = _topics_json(("Attika", 0.9), ("Fenster", 0.8), ("Stiege", 0.95))
        assert parse_topics(reply) == ["Attika", "Fenster", "Stiege"]

    def test_a_fenced_reply_is_read(self):
        assert parse_topics("```json\n" + _topics_json(("Attika", 0.9)) + "\n```") == ["Attika"]

    @pytest.mark.parametrize("term", sorted(ALLOWED_TAGS))
    def test_a_controlled_tag_is_never_a_topic(self, term):
        assert parse_topics(_topics_json((term, 0.99))) is None

    def test_duplicates_by_case_are_removed_and_the_first_is_kept(self):
        reply = _topics_json(("Attika", 0.9), ("attika", 0.9), ("ATTIKA", 0.8), ("Fenster", 0.9))
        assert parse_topics(reply) == ["Attika", "Fenster"]

    def test_an_empty_or_unparseable_reply_is_none(self):
        assert parse_topics("") is None
        assert parse_topics("Attika, Fenster") is None
        assert parse_topics("[") is None

    def test_items_that_are_not_objects_are_skipped(self):
        assert parse_topics(json.dumps(["Attika", {"thema": "Fenster", "sicherheit": 0.9}])) == ["Fenster"]

    def test_a_reply_where_every_topic_is_dropped_is_none(self):
        assert parse_topics(_topics_json(("Attika", 0.2), ("Fenster", 0.5))) is None


class TestSuggestTopics:
    def test_no_llm_asks_nothing_and_returns_none(self):
        assert suggest_topics("Text", "plan.pdf", None) is None

    @pytest.mark.parametrize("text", ["", "   \n\t  "])
    def test_no_text_asks_nothing(self, text):
        llm = _llm(_topics_json(("Attika", 0.9)))
        assert suggest_topics(text, "plan.pdf", llm) is None
        llm.invoke.assert_not_called()

    def test_the_confident_topics_of_the_reply_are_returned(self):
        llm = _llm(_topics_json(("Attika", 0.9), ("Dachrand", 0.5)))
        assert suggest_topics("Attika mit Blech", "detail.pdf", llm) == ["Attika"]

    def test_a_failed_call_is_none(self):
        llm = MagicMock()
        llm.invoke.side_effect = RuntimeError("LLM down")
        assert suggest_topics("Text", "plan.pdf", llm) is None

    def test_the_model_is_called_once_with_one_prompt_string(self):
        llm = _llm(_topics_json(("Attika", 0.9)))
        suggest_topics("Text", "plan.pdf", llm)
        llm.invoke.assert_called_once()
        assert isinstance(llm.invoke.call_args.args[0], str)

    def test_the_prompt_offers_the_existing_vocabulary_verbatim(self):
        llm = _llm("[]")
        suggest_topics("Text", "plan.pdf", llm, existing=["Holzrahmenbau", "Tiefgarage"])
        prompt = llm.invoke.call_args.args[0]
        assert "Holzrahmenbau" in prompt
        assert "Tiefgarage" in prompt

    def test_the_prompt_names_the_keys_the_parser_reads(self):
        llm = _llm("[]")
        suggest_topics("Text", "plan.pdf", llm)
        prompt = llm.invoke.call_args.args[0]
        assert '"thema"' in prompt
        assert '"sicherheit"' in prompt

    def test_the_prompt_carries_the_file_name_and_the_bounded_text(self):
        llm = _llm("[]")
        text = "x" * CLASSIFY_MAX_INPUT_CHARS + "BEYOND-THE-CUT"
        suggest_topics(text, "fassade-nord.pdf", llm)
        prompt = llm.invoke.call_args.args[0]
        assert "fassade-nord.pdf" in prompt
        assert "x" * CLASSIFY_MAX_INPUT_CHARS in prompt
        assert "BEYOND-THE-CUT" not in prompt

    def test_the_offered_vocabulary_is_bounded(self):
        existing = [f"Begriff{i:02d}" for i in range(MAX_TOPIC_VOCABULARY + 5)]
        llm = _llm("[]")
        suggest_topics("Text", "plan.pdf", llm, existing=existing)
        prompt = llm.invoke.call_args.args[0]
        assert f"Begriff{MAX_TOPIC_VOCABULARY - 1:02d}" in prompt
        assert f"Begriff{MAX_TOPIC_VOCABULARY:02d}" not in prompt

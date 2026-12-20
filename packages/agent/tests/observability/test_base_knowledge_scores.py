from __future__ import annotations

from agent.observability.base_knowledge_scores import BASE_KNOWLEDGE_SCORE_DEFINITIONS
from agent.observability.langfuse_scores import SCORE_DEFINITIONS


def test_its_definitions_are_in_the_one_list():
    assert set(BASE_KNOWLEDGE_SCORE_DEFINITIONS) <= set(SCORE_DEFINITIONS)

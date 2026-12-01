from __future__ import annotations

import re

import yaml

from agent.common.brand import PRODUCT_NAME
from agent.core.deep.middleware.prompt import STATIC_PROMPT_FILE
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.core.deep.middleware.prompt import stamp_static_prompt_for_turn
from agent.core.prompt import PROMPTS_DIR
from agent.core.prompt import bundled_static_block as legacy_bundled
from agent.core.prompt import render_static_block as legacy_render

TOKEN_BUDGET = 5_000


def _committed() -> str:
    return (PROMPTS_DIR / STATIC_PROMPT_FILE).read_text(encoding="utf-8")


def test_the_deep_prompt_stays_within_its_budget():
    paid = _committed().replace("{{ product_name }}", PRODUCT_NAME)
    assert len(paid) // 4 <= TOKEN_BUDGET


def test_rendered_it_is_well_under_half_of_what_the_legacy_prompt_sends():
    deep = render_static_block(bundled_static_block().text)
    legacy = legacy_render(legacy_bundled().text)
    print(f"static prompt: deep {len(deep)} chars (~{len(deep) // 4} tokens), legacy {len(legacy)} chars")
    assert len(deep) // 4 <= TOKEN_BUDGET
    assert len(deep) <= 0.5 * len(legacy)


def test_it_keeps_the_sections_and_teaches_markdown_not_the_envelope():
    text = _committed()
    for section in ("role", "good_answer", "legal_method", "voice", "formatting", "rules", "answer_form"):
        assert f"<{section}>" in text and f"</{section}>" in text, section
    for retired in (
        "answer_json",
        "answer_envelope",
        "escalate_to_deep",
        "KINDS",
        "`walkthrough`",
        "`handoff`",
        "skills_applied",
    ):
        assert retired not in text, retired
    assert "`task` with `deep-research`" in text
    assert "```card" in text and "**Quellen:**" in text and "**References:**" in text


def test_only_the_product_name_and_the_card_index_are_filled_in():
    assert sorted(re.findall(r"\{\{\s*(\w+)\s*\}\}", _committed())) == ["card_index", "product_name"]
    assert "{%" not in _committed()


def test_the_examples_front_matter_is_yaml_with_the_planned_fields():
    blocks = re.findall(r"\n---\n(.*?)\n---\n", _committed(), re.DOTALL)
    assert len(blocks) == 2
    fields = set()
    for block in blocks:
        parsed = yaml.safe_load(block)
        assert isinstance(parsed, dict)
        fields |= set(parsed)
    assert fields <= {"topic", "context", "verdict", "summary", "callout", "takeaways", "work", "confidence", "skills"}


async def test_the_stamp_is_the_rendered_bytes():
    assert await stamp_static_prompt_for_turn() == render_static_block(bundled_static_block().text)

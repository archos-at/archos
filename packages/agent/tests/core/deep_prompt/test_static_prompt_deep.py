from __future__ import annotations

import re

from agent.common.brand import PRODUCT_NAME
from agent.core.deep.middleware.prompt import STATIC_PROMPT_FILE
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.core.deep.middleware.prompt import stamp_static_prompt_for_turn
from agent.core.prompt import PROMPTS_DIR

TOKEN_BUDGET = 5_000


def _committed() -> str:
    return (PROMPTS_DIR / STATIC_PROMPT_FILE).read_text(encoding="utf-8")


def test_the_deep_prompt_stays_within_its_budget():
    paid = _committed().replace("{{ product_name }}", PRODUCT_NAME)
    assert len(paid) // 4 <= TOKEN_BUDGET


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
        "`confidence`",
        "`summary`",
        "`callout`",
        "`takeaways`",
        "`work`",
        "`skills`",
        "`task`",
        "deep-research",
    ):
        assert retired not in text, retired
    assert "deep_research" not in text
    assert "```card" in text and "**Quellen:**" in text and "**References:**" in text


def test_only_the_product_name_and_the_card_index_are_filled_in():
    assert sorted(re.findall(r"\{\{\s*(\w+)\s*\}\}", _committed())) == ["card_index", "product_name"]
    assert "{%" not in _committed()


HEADER = re.compile(r"\n---\n((?:[a-z_]+:[^\n]*\n){1,2})---\n")
LINE = re.compile(r"^(topic|verdict): (\S.*)$")


def test_the_examples_open_with_the_two_line_header_the_parser_reads():
    headers = HEADER.findall(_committed())
    assert len(headers) == 2
    keys = set()
    for header in headers:
        for line in header.splitlines():
            match = LINE.match(line)
            assert match, line
            keys.add(match.group(1))
            if match.group(1) == "verdict":
                parts = [part.strip() for part in match.group(2).split("|")]
                assert len(parts) in (2, 3) and all(parts), line
    assert keys == {"topic", "verdict"}


async def test_the_stamp_is_the_rendered_bytes():
    assert await stamp_static_prompt_for_turn() == render_static_block(bundled_static_block().text)


def test_a_site_not_stated_gets_no_value_before_the_question_for_it():
    from agent.common.knowledge_context import _GATE_NOTES

    text = _committed()
    assert "The site is never assumed" in text
    assert "ask for the country and Land first" in text
    assert "ask for the country and Land" in _GATE_NOTES["site_unknown"]


def test_a_law_key_has_a_citable_form_and_outranks_a_web_page():
    text = _committed()
    assert "`- [N] Bauordnung für Wien, § 63`" in text
    assert "A name in brackets is no citation" in text
    assert "a web page about law adds no requirement" in text

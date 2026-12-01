from __future__ import annotations

import re
from pathlib import Path

from agent.citations.references import CITATION_LINE_RE
from agent.citations.references import INLINE_CITATION_RE
from agent.common.answer_dialect import DIRECTIVE_BLOCKS
from agent.common.answer_dialect import DIRECTIVE_MARKERS
from agent.common.answer_dialect import PROJECT_KEYS
from agent.common.answer_markdown import flat_verdict
from agent.common.answer_markdown_stream import CARD_FENCE_INFO
from agent.common.answer_markdown_stream import HEADER_KEYS
from agent.common.answer_markdown_stream import is_sources_heading
from agent.common.answer_markdown_stream import read_answer
from agent.common.brand import PRODUCT_NAME
from agent.core.deep.middleware.prompt import STATIC_PROMPT_FILE
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.core.deep.middleware.prompt import stamp_static_prompt_for_turn
from agent.core.prompt import PROMPTS_DIR

TOKEN_BUDGET = 5_000
SECTIONS = ("role", "good_result", "working", "evidence", "legal_method", "voice", "formatting", "answer_form")
STATUS_MARKS = Path(__file__).resolve().parents[5] / "apps/workspace/shared/components/MarkdownRenderer/status-marks.ts"


def _committed() -> str:
    return (PROMPTS_DIR / STATIC_PROMPT_FILE).read_text(encoding="utf-8")


def _section(name: str) -> str:
    return _committed().split(f"\n<{name}>\n")[1].split(f"\n</{name}>")[0]


ANSWER_AS_THE_FORM_DESCRIBES = """---
topic: Corridor
verdict: 1,20\u00a0m | Minimum corridor width | Guideline N, 0.0, edition YYYY
---
The corridor must be at least **1,20\u00a0m** wide [1]. Section A-A shows 1,25\u00a0m [2], a reading.

**References:**
- [1] guideline_n.pdf, p.12
- [2] section_a-a.pdf, p.1
"""


def test_the_deep_prompt_stays_within_its_budget():
    paid = _committed().replace("{{ product_name }}", PRODUCT_NAME)
    assert len(paid) // 4 <= TOKEN_BUDGET


def test_the_sections_are_the_recorded_ones_in_order_and_each_is_closed():
    text = "\n" + _committed()
    opened = re.findall(r"\n<([a-z_]+)>\n", text)
    assert tuple(opened) == SECTIONS
    for name in opened:
        assert text.count(f"\n<{name}>\n") == text.count(f"\n</{name}>\n") == 1, name


def test_it_teaches_markdown_not_the_retired_envelope():
    text = _committed()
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
        "deep_research",
    ):
        assert retired not in text, retired


def test_only_the_product_name_and_the_card_index_are_filled_in():
    assert sorted(re.findall(r"\{\{\s*(\w+)\s*\}\}", _committed())) == ["card_index", "product_name"]
    assert "{%" not in _committed()


def test_the_answer_form_names_what_the_parsers_read():
    form = _section("answer_form")
    for key in HEADER_KEYS:
        assert f"`{key}: <" in form, key
    assert f"```{CARD_FENCE_INFO} fence" in form and "one JSON object with its `type`" in form
    labels = re.findall(r"`(\*\*[A-Za-zÄÖÜäöü]+:\*\*)`", form)
    assert labels == ["**Quellen:**", "**References:**"]
    assert all(is_sources_heading(label) for label in labels)
    assert "- [N] " in form and "`[1]`" in form
    assert "exactly as the tool or the building-law record gives it" in form
    assert form.index("{{ card_index }}") > form.index("```card")


def test_the_header_is_described_in_the_order_the_parser_writes_it():
    form = _section("answer_form")
    places = [form.index(f"`{key}: <") for key in HEADER_KEYS]
    assert places == sorted(places)
    assert "`topic` before `verdict`" in form and "before any prose" in form
    assert "Leave the line out" in form


def test_an_answer_written_as_the_form_describes_reads_as_the_parser_reads_it():
    answer = read_answer(ANSWER_AS_THE_FORM_DESCRIBES)
    assert answer.fields is not None and tuple(answer.fields) == HEADER_KEYS
    verdict = flat_verdict(answer.fields["verdict"], answer.fields["topic"])
    assert verdict is not None and len(verdict["value"]) < 60
    assert set(verdict["reference"]) == {"document", "section", "edition"}
    assert verdict["value"] in answer.prose and "---" not in answer.prose
    cited = set(INLINE_CITATION_RE.findall(answer.prose))
    listed = {number for number, _ in CITATION_LINE_RE.findall(answer.sources_text)}
    assert cited == listed == {"1", "2"}
    assert is_sources_heading(answer.sources_text.strip().splitlines()[0])
    assert read_answer("Plain reply.").fields is None


def test_the_prompt_holds_no_example_and_no_german_but_the_tokens_code_reads():
    text = _committed()
    assert "<examples>" not in text and "User:" not in text
    outside_code = re.sub(r"`[^`\n]*`", "", text)
    assert not re.search(r"[äöüÄÖÜß„“]", outside_code)
    german_tokens = set(re.findall(r"`([^`\n]*[äöüÄÖÜß][^`\n]*)`", text))
    assert german_tokens <= {"erfüllt", "nicht erfüllt", "zu prüfen"}


def test_the_rich_blocks_taught_are_the_ones_the_server_keeps():
    formatting = _section("formatting")
    taught = set(re.findall(r"`:::([a-z][a-z-]*)", formatting)) - {"name"}
    assert taught == set(DIRECTIVE_BLOCKS)
    keys = set(re.findall(r"`([a-z][a-z0-9_]+)`", formatting.split("The keys are", 1)[1].split(".", 1)[0]))
    assert keys == set(PROJECT_KEYS)
    for by in re.findall(r"by=([a-z_0-9]+)", formatting):
        assert by in PROJECT_KEYS, by
    markers = set(re.findall(r"`:([a-z]+)`", formatting))
    assert markers and markers <= set(DIRECTIVE_MARKERS)


def test_every_status_word_taught_is_one_the_renderer_marks():
    rendered = set(re.findall(r"\['([^']+)', '[a-z]+'", STATUS_MARKS.read_text(encoding="utf-8")))
    assert len(rendered) > 20
    line = next(line for line in _section("formatting").splitlines() if line.startswith("A status cell"))
    taught = re.findall(r"`([^`]+)`", line)
    assert len(taught) >= 10
    assert set(taught) <= rendered, set(taught) - rendered


async def test_the_stamp_is_the_rendered_bytes():
    assert await stamp_static_prompt_for_turn() == render_static_block(bundled_static_block().text)

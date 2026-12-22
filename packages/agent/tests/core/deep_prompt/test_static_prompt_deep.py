from __future__ import annotations

import re
from pathlib import Path

from agent.citations.entries import SourceEntry
from agent.citations.references import CITATION_LINE_RE
from agent.citations.references import INLINE_CITATION_RE
from agent.citations.registry import PASSAGE_ID_PREFIX
from agent.citations.registry import SourceRegistry
from agent.citations.verification import verify_citations
from agent.common.answer_dialect import DIRECTIVE_BLOCKS
from agent.common.answer_dialect import DIRECTIVE_MARKERS
from agent.common.answer_dialect import PROJECT_KEYS
from agent.common.answer_markdown import flat_verdict
from agent.common.answer_markdown_stream import CARD_FENCE_INFO
from agent.common.answer_markdown_stream import HEADER_KEYS
from agent.common.answer_markdown_stream import is_sources_heading
from agent.common.answer_markdown_stream import read_answer
from agent.core.deep.middleware.prompt import STATIC_PROMPT_FILE
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.core.deep.middleware.prompt import stamp_static_prompt_for_turn
from agent.core.prompt import PROMPTS_DIR

STATUS_MARKS = Path(__file__).resolve().parents[5] / "apps/workspace/shared/components/MarkdownRenderer/status-marks.ts"


def _committed() -> str:
    return (PROMPTS_DIR / STATIC_PROMPT_FILE).read_text(encoding="utf-8")


def _section(name: str) -> str:
    return _committed().split(f"\n<{name}>\n")[1].split(f"\n</{name}>")[0]


ANSWER_AS_THE_FORM_DESCRIBES = """---
topic: Corridor
verdict: 1,20\u00a0m | Minimum corridor width | Guideline N, 0.0, edition YYYY
---
The corridor must be at least **1,20\u00a0m** wide [S1]. Section A-A shows 1,25\u00a0m [S2], a reading.
"""


def test_only_the_product_name_and_the_card_index_are_filled_in():
    assert sorted(re.findall(r"\{\{\s*(\w+)\s*\}\}", _committed())) == ["card_index", "product_name"]
    assert "{%" not in _committed()


def test_the_answer_form_names_what_the_parsers_read():
    form = _section("answer_form")
    for key in HEADER_KEYS:
        assert f"`{key}: <" in form, key
    assert f"```{CARD_FENCE_INFO} fence" in form and "one JSON object with its `type`" in form
    assert f"`[{PASSAGE_ID_PREFIX}` and a number" in form
    assert "write no sources list" in form
    assert not re.findall(r"`\*\*[A-Za-zÄÖÜäöü]+:\*\*`", form), "a sources heading the model no longer writes"
    assert form.index("{{ card_index }}") > form.index("```card")


def test_an_answer_written_as_the_form_describes_reads_as_the_parser_reads_it():
    answer = read_answer(ANSWER_AS_THE_FORM_DESCRIBES)
    assert answer.fields is not None and tuple(answer.fields) == HEADER_KEYS
    verdict = flat_verdict(answer.fields["verdict"], answer.fields["topic"])
    assert verdict is not None and len(verdict["value"]) < 60
    assert set(verdict["reference"]) == {"document", "section", "edition"}
    assert verdict["value"] in answer.prose and "---" not in answer.prose
    assert answer.sources_text == ""
    registry = SourceRegistry()
    for key in ("guideline_n.pdf, p.12", "section_a-a.pdf, p.1"):
        registry.add_passage(SourceEntry(citation_key=key, chunk_text=f"text of {key}"))
    verified = verify_citations(answer.prose, registry)
    body, _, listed = verified.verified_report.partition("\n## ")
    assert set(INLINE_CITATION_RE.findall(body)) == {n for n, _ in CITATION_LINE_RE.findall(listed)} == {"1", "2"}
    assert is_sources_heading("## " + listed.splitlines()[0])
    assert f"[{PASSAGE_ID_PREFIX}" not in verified.verified_report
    assert read_answer("Plain reply.").fields is None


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

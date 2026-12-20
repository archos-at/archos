from __future__ import annotations

from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.citations.registry import SourceRegistry
from agent.common.answer_envelope import AnswerMeta
from agent.common.answer_envelope import AnswerMetaVerdict
from agent.common.answer_markdown import answer_meta_from_fields
from agent.common.answer_markdown import derive_answer_kind
from agent.common.answer_markdown import header_text
from agent.common.answer_markdown import proposed_work
from agent.common.answer_markdown import skills_read
from agent.common.answer_markdown import unread_parts
from agent.common.answer_markdown import with_card_fences
from agent.common.answer_markdown_stream import MarkdownAnswerStream
from agent.common.answer_markdown_stream import read_answer
from agent.common.tool_facts import Proposed
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import with_facts
from agent.core.live_answer import LiveAnswer


def test_a_flat_verdict_takes_the_topic_as_its_subject():
    meta = answer_meta_from_fields({"topic": "Absturzsicherung nach § 6 Abs. 1: Brüstungen", "verdict": "1,00 m"})

    assert meta.verdict == AnswerMetaVerdict(value="1,00 m", subject="Absturzsicherung nach § 6 Abs. 1: Brüstungen")


def test_a_verdict_may_name_its_subject_and_reference_itself():
    meta = answer_meta_from_fields({"verdict": "1,00 m | Mindesthöhe | OIB-Richtlinie 4, Punkt 4.3, Ausgabe Mai 2023"})

    assert (meta.verdict.value, meta.verdict.subject) == ("1,00 m", "Mindesthöhe")
    assert meta.verdict.reference.model_dump() == {
        "document": "OIB-Richtlinie 4",
        "section": "Punkt 4.3",
        "edition": "Ausgabe Mai 2023",
    }


def test_a_verdict_with_no_subject_fails_open_and_is_recorded():
    fields = {"verdict": "REI 60"}
    meta = answer_meta_from_fields(fields)

    assert meta is None
    assert unread_parts(fields, meta, [{"type": "x"}, None]) == ["verdict", "card"]


def test_the_live_masthead_shows_a_flat_verdict():
    shown = LiveAnswer(SourceRegistry()).masthead({"topic": "Fluchtweg", "verdict": "höchstens 40 m"})

    assert shown is not None
    assert shown["verdict"] == {"value": "höchstens 40 m", "subject": "Fluchtweg"}


def test_the_header_and_the_cards_are_written_back_in_the_models_form():
    header = "---\ntopic: Fluchtweg\nverdict: höchstens 40 m\n---\n"
    text = header + 'Die Länge [1].\n\n```card\n{"type": "ifc_model_picker"}\n```\n'
    answer = read_answer(text, first_card=3)

    assert header_text(answer.fields) == "---\ntopic: Fluchtweg\nverdict: höchstens 40 m\n---\n"
    assert "[[card:3]]" in answer.prose
    rebuilt = header_text(answer.fields) + with_card_fences(answer.prose, {3: answer.cards[0]})
    assert rebuilt.rstrip() == text.rstrip()


def _ran(facts: ToolFacts, status: str = "success") -> ToolMessage:
    return ToolMessage("x", tool_call_id="c1", name="call_operation", status=status, artifact=with_facts(None, facts))


def test_work_is_what_the_turn_proposed():
    proposed = ToolFacts(
        proposed=Proposed("Renames the folder. Two files move.", "0e9c4f5a-1b2c-4d3e-8f9a-0b1c2d3e4f5a")
    )

    assert proposed_work([AIMessage("Gelesen."), _ran(ToolFacts(evidence="{}")), _ran(proposed)]) == {
        "proposed": [{"text": "Renames the folder.", "ref": "0e9c4f5a-1b2c-4d3e-8f9a-0b1c2d3e4f5a"}]
    }
    assert proposed_work([_ran(ToolFacts()), _ran(proposed, status="error")]) is None


def test_the_skills_applied_are_the_skills_whose_method_was_read():
    calls = [
        {"name": "read_file", "args": {"file_path": "/skills/brandschutz/SKILL.md", "limit": 1000}},
        {"name": "read_file", "args": {"file_path": "/skills/brandschutz/SKILL.md"}},
        {"name": "read_file", "args": {"file_path": "/drafts/brief.md"}},
        {"name": "knowledge_search", "args": {"query": "SKILL.md"}},
    ]
    assert skills_read(calls) == ("brandschutz",)


def test_the_kind_is_derived_in_order_handoff_work_ruling_direct_walkthrough():
    ruling = AnswerMeta(verdict=AnswerMetaVerdict(value="1,00 m", subject="Höhe"))

    assert derive_answer_kind(ruling, handed_off=True, proposed=True, retrieved=True) == "handoff"
    assert derive_answer_kind(ruling, handed_off=False, proposed=True, retrieved=True) == "work"
    assert derive_answer_kind(ruling, handed_off=False, proposed=False, retrieved=False) == "ruling"
    assert derive_answer_kind(None, handed_off=False, proposed=False, retrieved=False) == "direct"
    assert derive_answer_kind(AnswerMeta(topic="T"), handed_off=False, proposed=False, retrieved=False) == "walkthrough"
    assert derive_answer_kind(None, handed_off=False, proposed=False, retrieved=True) == "walkthrough"


def test_the_header_between_its_delimiters_is_read_as_the_prompt_teaches_it():
    text = "---\nverdict: REI 60 | Treppenhauswände in GK 4\n---\nTragende Wände brauchen REI 60 [1]."
    for size in (1, 2, 5, len(text)):
        reader = MarkdownAnswerStream()
        shown = "".join(reader.feed(text[i : i + size]) for i in range(0, len(text), size)) + reader.finish()
        assert reader.masthead == {"verdict": "REI 60 | Treppenhauswände in GK 4"}
        assert shown == "Tragende Wände brauchen REI 60 [1]."


def test_a_list_at_the_start_is_prose_not_a_header():
    assert read_answer("- eins\n- zwei").prose == "- eins\n- zwei"

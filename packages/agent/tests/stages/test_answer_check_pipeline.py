from __future__ import annotations

import json
from dataclasses import fields as dataclass_fields
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from agent_testing.claim_judge_stub import failing_judge
from agent_testing.claim_judge_stub import stub_judge
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.common.claim_judge import Evidence
from agent.common.claim_judge import Finding
from agent.common.claim_judge import Unavailable
from agent.common.claim_judge import parse_reply
from agent.common.tool_facts import Proposed
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import with_facts
from agent.core import answer_pipeline
from agent.core.answer_pipeline import answer_index
from agent.core.deep.harness import deep_pending_check
from agent.core.deep.middleware.settle import settle_answer
from agent.core.ledger import answer_fields
from agent.core.models import ResearchAgentState
from agent.stages import confidence_check
from agent.stages.confidence_check import DeferredCheck
from agent.stages.confidence_check import judge_answer

APPROVALS = (
    '{"items": [{"assignee": "Anna Berger", "status": "pending", "document": "Einreichplan EG"},'
    '{"assignee": "Anna Berger", "status": "pending", "document": "Schnitt A-A"},'
    '{"assignee": "Anna Berger", "status": "approved", "document": "Lageplan"}]}'
)


class _Prose:
    def format(self, prose: str) -> str:
        return prose.replace("\\n", "\n").replace('\\"', '"')


ANSWER_ENVELOPE = _Prose()
NO_JUDGE = object()


def _workspace_read(call_id: str = "w1") -> list:
    return [
        AIMessage(
            content="",
            tool_calls=[
                {
                    "id": call_id,
                    "name": "call_operation",
                    "args": {"name": "project-approvals-list", "input": {"params": {"projectId": "p1"}}},
                }
            ],
        ),
        ToolMessage(
            content="x",
            tool_call_id=call_id,
            name="call_operation",
            artifact=with_facts(None, ToolFacts(from_door=True, evidence=APPROVALS)),
        ),
    ]


async def _finalize(
    messages: list, registry: SourceRegistry | None = None, judge=None, context: tuple[str, ...] = (), **kwargs
):
    registry = registry if registry is not None else SourceRegistry()
    measured = [SimpleNamespace(value_text=value) for value in kwargs.pop("measured_values", ())]
    with patch("agent.core.deep.middleware.settle.get_measurement_captures", return_value=measured):
        settled = await settle_answer(
            messages, answer_index(messages), registry=registry, tools=[], patch=None, context=context, **kwargs
        )
    fields = answer_fields(settled.final, turn_sources=[], turn_measurements=[], measurement_grounded=False)
    state = ResearchAgentState(messages=[], **fields)
    judge = None if judge is NO_JUDGE else judge or stub_judge()
    pending = deep_pending_check({"answer_result": {**fields, "evidence": settled.evidence}}, judge)
    final = SimpleNamespace(**{f.name: getattr(settled.final, f.name) for f in dataclass_fields(settled.final)})
    final.pending_check = pending
    return final, state


async def _graded(messages: list, registry: SourceRegistry | None = None, judge=None, **kwargs) -> dict:
    final, state = await _finalize(messages, registry, judge=judge, **kwargs)
    assert final.pending_check is not None and state.confidence_pending is False
    return await judge_answer(DeferredCheck(replace(final.pending_check, gates=state.confidence_gates)))


async def _evidence(messages: list, registry: SourceRegistry | None = None, **kwargs) -> Evidence:
    calls: list[Evidence] = []
    final, _ = await _finalize(messages, registry, judge=stub_judge(calls=calls), **kwargs)
    assert calls == [], "the judge never runs while the answer settles"
    return final.pending_check.evidence


def _oib_passage(text: str = "11.2.1 Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen."):
    return SourceEntry(
        citation_key="oib-rl_3.pdf, p.7", source_type="knowledge_layer", tool_name="knowledge_search", chunk_text=text
    )


async def test_the_level_is_the_checks_and_the_findings_ride_in_the_one_output():
    finding = Finding("Der Gang ist 1,50 m breit", "contradicted", "Der Schnitt nennt 1,10 m.", "[1] Schnitt A-A")
    prose = "Anna Berger hat 3 Freigaben."
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    graded = await _graded(messages, judge=stub_judge("low", [finding]))

    assert graded["answer_confidence"] == "low" and graded["answer_confidence_version"] == 2
    assert graded["confidence_check"] == {
        "status": "judged",
        "level": "low",
        "findings": [finding.to_wire()],
        "sources_checked": 0,
    }


async def test_settling_the_answer_guesses_no_level_and_never_waits_for_the_judge():
    calls: list[Evidence] = []
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose="3."))]

    final, state = await _finalize(messages, judge=stub_judge("high", calls=calls))

    assert calls == [] and final.pending_check is not None
    assert not hasattr(state, "answer_confidence") and not hasattr(state, "confidence_check")


async def test_the_check_reads_the_question_the_answer_and_this_turns_records():
    prose = "Anna Berger hat 3 Freigaben, davon 2 offen."
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    evidence = await _evidence(messages, context=("PROJECT_CONTEXT v1\nconfirmed:\n- address: Lacknergasse 98",))

    assert evidence.question == "Was liegt bei Anna?" and evidence.answer == prose
    assert any(r.startswith("project-approvals-list (read):") and "Anna Berger" in r for r in evidence.records)
    assert any("Lacknergasse 98" in c for c in evidence.context)


async def test_an_offer_this_turn_made_reaches_the_check_as_an_offer_and_no_record():
    offered = ToolFacts(from_door=True, evidence="Change c1: previewed.", proposed=Proposed("Wand verschieben"))
    offer = [
        AIMessage(
            content="", tool_calls=[{"id": "o1", "name": "call_operation", "args": {"name": "cad-change-preview"}}]
        ),
        ToolMessage(content="x", tool_call_id="o1", name="call_operation", artifact=with_facts(None, offered)),
    ]
    messages = [
        HumanMessage("Schieb die Wand."),
        *_workspace_read(),
        *offer,
        AIMessage(ANSWER_ENVELOPE.format(prose="Bereit.")),
    ]

    evidence = await _evidence(messages)

    assert [r.partition(" (")[0] for r in evidence.records] == ["project-approvals-list"]
    assert [o.partition(":")[0] for o in evidence.offers] == ["cad-change-preview (proposed)"]


async def test_last_turns_workspace_read_is_not_this_turns_evidence():
    prose = "Anna Berger hat 3 Freigaben."
    messages = [
        HumanMessage("Was liegt bei Anna?"),
        *_workspace_read(),
        AIMessage("Drei."),
        HumanMessage("Und jetzt?"),
        AIMessage(ANSWER_ENVELOPE.format(prose=prose)),
    ]

    final, _ = await _finalize(messages)

    assert final.pending_check is None, "last turn's read neither grounds this answer nor makes it gradable"


async def test_a_passage_goes_in_whole_however_far_in_its_rule_stands():
    rule = "Punkt 9.4: Der Fluchtweg muss mindestens 1,20 m breit sein."
    registry = SourceRegistry()
    registry.add(_oib_passage("Allgemeines. " * 230 + rule))
    prose = "Der Fluchtweg muss 1,20 m breit sein [1].\n\n**Quellen:**\n- [1] oib-rl_3.pdf, p.7"
    messages = [HumanMessage("Wie breit?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    evidence = await _evidence(messages, registry)

    [passage] = evidence.passages
    assert passage.cited and passage.label == "[1] oib-rl_3.pdf, p.7"
    assert passage.text.index(rule) > 2800 and passage.text.endswith(rule)


async def test_the_quote_check_tells_the_check_which_quotation_held():
    registry = SourceRegistry()
    registry.add(_oib_passage())
    prose = (
        "Laut OIB gilt: „Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen“ [1]. "
        "Außerdem: „Jeder Raum braucht zwei Fenster nach Süden“ [1]."
        "\n\n**Quellen:**\n- [1] oib-rl_3.pdf, p.7"
    )
    messages = [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    evidence = await _evidence(messages, registry)

    assert any("2,50 m betragen" in quote for quote in evidence.quotes_found)
    assert any("zwei Fenster" in quote for quote in evidence.quotes_not_found)
    assert not any("zwei Fenster" in quote for quote in evidence.quotes_found)


async def test_a_quotation_that_holds_far_from_its_marker_is_never_called_missing():
    registry = SourceRegistry()
    registry.add(_oib_passage())
    prose = (
        "Es heißt: „Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen“. "
        "Das gilt im ganzen Haus. So steht es im Punkt zur Raumhöhe [1]."
        "\n\n**Quellen:**\n- [1] oib-rl_3.pdf, p.7"
    )
    messages = [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    evidence = await _evidence(messages, registry)

    assert not evidence.quotes_not_found
    assert any("2,50 m betragen" in quote for quote in evidence.quotes_found)


async def test_a_quote_no_passage_holds_caps_a_high_check_at_medium():
    registry = SourceRegistry()
    registry.add(_oib_passage())
    prose = (
        "Die Raumhöhe regelt Punkt 11.2.1: „Jeder Raum braucht zwei Fenster nach Süden“ [1]."
        "\n\n**Quellen:**\n- [1] oib-rl_3.pdf, p.7"
    )
    messages = [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    final, _ = await _finalize(messages, registry)
    graded = await _graded(messages, registry, judge=stub_judge("high"))

    assert final.quotes_verified is False and graded["confidence_check"]["level"] == "high"
    assert graded["answer_confidence"] == "medium" and graded["answer_confidence_capped_reason"] == "quote_unverified"


async def test_an_unavailable_check_surfaces_no_level_and_is_scored(monkeypatch):
    written: list = []
    monkeypatch.setattr(answer_pipeline, "emit_scores", lambda scores, **_: written.extend(scores))
    monkeypatch.setattr(confidence_check, "emit_scores", lambda scores, **_: written.extend(scores))
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose="3."))]

    graded = await _graded(messages, judge=failing_judge())

    reason = {"cause": "timeout", "error_type": "TimeoutError", "elapsed_ms": 12_000}
    assert graded == {"confidence_check": {"status": "unavailable", "unavailable_reason": reason}}
    by_name = {score.name: score for score in written}
    assert by_name["confidence-judge-unavailable"].value == 1.0
    assert by_name["confidence-judge-unavailable-reason"].value == "timeout"
    assert "TimeoutError" in by_name["confidence-judge-unavailable-reason"].comment


async def test_no_judge_at_all_is_the_same_unavailable_turn():
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose="3."))]

    final, _ = await _finalize(messages, judge=NO_JUDGE)
    graded = await judge_answer(DeferredCheck(final.pending_check))

    assert graded["confidence_check"]["unavailable_reason"] == {"cause": "no_judge"}
    assert "answer_confidence" not in graded


async def test_the_unavailable_reason_reaches_the_stored_turn_through_the_wire_model():
    from agent.common.wire_confidence import ConfidenceCheck

    reason = Unavailable("unparseable", finish_reason="length", truncated=True, elapsed_ms=9_100, answer_chars=40)
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose="3."))]

    graded = await _graded(messages, judge=failing_judge(reason=reason))

    check = ConfidenceCheck.model_validate(graded["confidence_check"])
    assert check.unavailable_reason is not None and check.unavailable_reason.truncated is True
    assert check.unavailable_reason.cause == "unparseable" and check.level is None


async def test_a_judged_level_and_the_dropped_labels_are_scored(monkeypatch):
    written: list = []
    monkeypatch.setattr(answer_pipeline, "emit_scores", lambda scores, **_: written.extend(scores))
    monkeypatch.setattr(confidence_check, "emit_scores", lambda scores, **_: written.extend(scores))
    prose = "Anna Berger hat 3 Freigaben. Laut OIB gilt das immer [4]."
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    await _graded(messages, judge=stub_judge("medium"))

    by_name = {score.name: score.value for score in written}
    assert by_name["confidence-judged-level"] == "medium"
    assert by_name["confidence-judge-unavailable"] == 0.0
    assert by_name["confidence-findings-contradicted"] == 0.0
    assert by_name["citations-dropped-labelled"] == 1.0


async def test_an_answer_that_drew_on_nothing_is_not_checked():
    messages = [HumanMessage("Hallo"), AIMessage("Guten Tag.")]

    final, state = await _finalize(messages)

    assert final.pending_check is None and state.confidence_pending is False


async def test_an_answer_that_drew_on_the_turn_is_checked_without_any_self_report():
    prose = "Anna Berger hat 3 Freigaben."
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(prose)]

    graded = await _graded(messages, judge=stub_judge("high"))

    assert graded["answer_confidence"] == "high"


async def test_a_measurement_and_a_reading_reach_the_check_and_a_place_is_no_passage():
    registry = SourceRegistry()
    registry.add(_look_place_entry())
    messages = [HumanMessage("Wie breit ist der Gang?"), AIMessage(ANSWER_ENVELOPE.format(prose=LOOK_PROSE))]

    evidence = await _evidence(messages, registry, measured_values=["2,70 m"])

    assert list(evidence.measurements) == ["2,70 m"] and not evidence.passages
    assert any("Gangbreite 1,10 m" in reading for reading in evidence.readings)


async def test_a_page_looked_at_this_turn_reaches_the_check():
    seen = ToolFacts(from_door=True, looked_at=["/server/A/Scan.pdf, page 1 -> Page 1 of 1"])
    asked = {"id": "l1", "name": "call_operation", "args": {"name": "document-look", "input": {}}}
    look = [
        AIMessage(content="", tool_calls=[asked]),
        ToolMessage(content="x", tool_call_id="l1", name="call_operation", artifact=with_facts(None, seen)),
    ]
    messages = [HumanMessage("Bis wann?"), *_workspace_read(), *look, AIMessage(ANSWER_ENVELOPE.format(prose="Bald."))]

    assert list((await _evidence(messages)).pages_looked_at) == seen.looked_at


async def test_a_record_never_enters_the_source_registry():
    registry = SourceRegistry()
    prose = "Anna Berger hat 3 Freigaben."
    messages = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    final, state = await _finalize(messages, registry)

    assert registry.all_sources() == []
    assert final.citation_grounded is False and state.verified_sources is None


async def test_a_locus_the_cited_passage_does_not_hold_is_removed_from_the_answer():
    from agent.citations.entries import DROPPED_CITATION_MARKER
    from agent.citations.entries import SourceEntry

    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            citation_key="oib-rl_3.pdf, p.7",
            source_type="knowledge_layer",
            tool_name="knowledge_search",
            chunk_text="11.2.1 Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen.",
            clause="11.2.1",
        )
    )
    prose = (
        "Die Raumhöhe regelt Punkt 11.2.1 [1], die Belichtung Punkt 9.1 [1]."
        "\\n\\n**Quellen:**\\n- [1] oib-rl_3.pdf, p.7"
    )
    messages = [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    final, _ = await _finalize(messages, registry)

    assert "Punkt 11.2.1 [1], die Belichtung Punkt 9.1." in final.content
    assert DROPPED_CITATION_MARKER not in final.content


def _hold_a_look(reading: str, name: str = "Grundriss_EG.pdf") -> None:
    from agent.tools.look.cards import note_look

    resolved = SimpleNamespace(file_name=name, collection="proj_1", target=None)
    note_look(resolved, 2, [0.1, 0.1, 0.3, 0.2], question="Türbreite?", reading=reading)


def _look_place_entry(region=(0.1, 0.2, 0.3, 0.4)):
    from agent.citations.extraction import extract_sources_from_tool_result
    from agent.common.grounding_block import capturing_grounding_blocks
    from agent.tools.look.place import place_facts
    from agent.tools.look.place import render_place

    resolved = SimpleNamespace(file_name="Schnitt A-A.pdf", collection="proj_1", target=None)
    with capturing_grounding_blocks():
        text = render_place(
            place_facts(resolved, 2, region), "Region of the page.", "Gelesen: Gangbreite 1,10 m (dimension, high)"
        )
        [entry] = extract_sources_from_tool_result("look", text)
    return entry


LOOK_PROSE = "Der Gang ist 1,10 m breit [1].\\n\\n**Quellen:**\\n- [1] Schnitt A-A.pdf, p.2"


async def test_a_place_is_a_citation_and_no_grounding_for_the_law():
    registry = SourceRegistry()
    registry.add(_look_place_entry())
    prose = (
        "Der Gang ist 1,10 m breit [1]. Der Fluchtweg muss nach § 5 der Bauordnung mindestens 1,20 m breit sein."
        "\\n\\n**Quellen:**\\n- [1] Schnitt A-A.pdf, p.2"
    )
    messages = [HumanMessage("Passt der Gang?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))]

    final, state = await _finalize(messages, registry)

    assert final.citation_grounded is False


async def test_the_look_scores_count_looks_and_say_whether_a_region_look_came_first(monkeypatch):
    from agent.cards.registry import CardRegistry
    from agent.cards.registry import reset_card_registry
    from agent.cards.registry import set_card_registry
    from agent.tools.look.cards import note_look

    written: list = []
    monkeypatch.setattr(answer_pipeline, "emit_scores", lambda scores, **_: written.extend(scores))
    monkeypatch.setattr(confidence_check, "emit_scores", lambda scores, **_: written.extend(scores))
    registry = SourceRegistry()
    registry.add(_look_place_entry())
    token = set_card_registry(CardRegistry())
    try:
        resolved = SimpleNamespace(file_name="Schnitt A-A.pdf", collection="proj_1", target=None)
        note_look(resolved, 2, None, question="", reading="")
        note_look(resolved, 2, [0.1, 0.2, 0.3, 0.4], question="Breite?", reading="Gangbreite 1,10 m")
        messages = [HumanMessage("Wie breit ist der Gang?"), AIMessage(ANSWER_ENVELOPE.format(prose=LOOK_PROSE))]

        await _finalize(messages, registry)
    finally:
        reset_card_registry(token)

    by_name = {score.name: score.value for score in written}
    assert by_name["look-count"] == 2.0 and by_name["looked-before-measurement"] == 1.0


async def test_an_overview_only_turn_that_states_a_drawing_value_scores_zero(monkeypatch):
    from agent.cards.registry import CardRegistry
    from agent.cards.registry import reset_card_registry
    from agent.cards.registry import set_card_registry
    from agent.tools.look.cards import note_look

    written: list = []
    monkeypatch.setattr(answer_pipeline, "emit_scores", lambda scores, **_: written.extend(scores))
    monkeypatch.setattr(confidence_check, "emit_scores", lambda scores, **_: written.extend(scores))
    registry = SourceRegistry()
    registry.add(_look_place_entry(region=None))
    token = set_card_registry(CardRegistry())
    try:
        resolved = SimpleNamespace(file_name="Schnitt A-A.pdf", collection="proj_1", target=None)
        note_look(resolved, 2, None, question="Breite?", reading="Gangbreite 1,10 m")
        messages = [HumanMessage("Wie breit ist der Gang?"), AIMessage(ANSWER_ENVELOPE.format(prose=LOOK_PROSE))]

        await _finalize(messages, registry)
    finally:
        reset_card_registry(token)

    by_name = {score.name: score.value for score in written}
    assert by_name["look-count"] == 1.0 and by_name["looked-before-measurement"] == 0.0


async def test_a_turn_with_no_drawing_value_writes_no_looked_before_measurement(monkeypatch):
    written: list = []
    monkeypatch.setattr(answer_pipeline, "emit_scores", lambda scores, **_: written.extend(scores))
    monkeypatch.setattr(confidence_check, "emit_scores", lambda scores, **_: written.extend(scores))
    messages = [HumanMessage("Hallo"), AIMessage(ANSWER_ENVELOPE.format(prose="Guten Tag."))]

    await _finalize(messages)

    names = {score.name for score in written}
    assert "look-count" in names and "looked-before-measurement" not in names


VERIFICATION_MARKER_SPELLINGS = (
    "[nicht wörtlich in der Quelle belegt]",
    "[Beleg nicht verifiziert]",
    "(quote not found verbatim in the source)",
    "(citation not verified)",
)

_MARKER_CASES = {
    "unresolved": (
        "Die Raumhöhe beträgt 2,50 m [1]. Das gilt immer [2].",
        "\\n\\n**Quellen:**\\n- [1] oib-rl_3.pdf, p.7\\n- [2] erfunden.pdf, p.1",
    ),
    "locus": (
        "Die Raumhöhe regelt Punkt 11.2.1 [1], die Belichtung Punkt 9.1 [1].",
        "\\n\\n**Quellen:**\\n- [1] oib-rl_3.pdf, p.7",
    ),
    "quote": (
        "Es gilt: „Aufenthaltsräume müssen eine Sprinkleranlage haben“ [1].",
        "\\n\\n**Quellen:**\\n- [1] oib-rl_3.pdf, p.7",
    ),
}


@pytest.mark.asyncio
@pytest.mark.parametrize("case", sorted(_MARKER_CASES))
@pytest.mark.parametrize("retrieved", [True, False], ids=["retrieved", "nothing-retrieved"])
async def test_no_verification_marker_reaches_the_answer(case, retrieved):
    registry = SourceRegistry()
    if retrieved:
        registry.add(_oib_passage())
    body, sources = _MARKER_CASES[case]
    messages = [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=body + sources))]

    final, _ = await _finalize(messages, registry)

    for spelling in VERIFICATION_MARKER_SPELLINGS:
        assert spelling not in final.content, (case, spelling)


@pytest.mark.asyncio
@pytest.mark.parametrize(("gate", "unsettled"), [("none", True), ("core", False)])
async def test_an_answer_resting_on_law_the_records_do_not_settle_is_marked(gate, unsettled):
    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import set_turn_knowledge_context

    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            citation_key="oib-rl_3.pdf, p.7",
            source_type="knowledge_layer",
            tool_name="knowledge_search",
            shelf="base",
            chunk_text="11.2.1 Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen.",
        )
    )
    prose = "Die Raumhöhe beträgt mindestens 2,50 m [1].\\n\\n**Quellen:**\\n- [1] oib-rl_3.pdf, p.7"
    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country="AT", retrieval_countries=frozenset({"AT"})))
    try:
        _, state = await _finalize(
            [HumanMessage("Raumhöhe?"), AIMessage(ANSWER_ENVELOPE.format(prose=prose))], registry
        )
    finally:
        set_turn_knowledge_context(None)

    assert state.answer_law_unsettled is unsettled


async def test_what_an_earlier_turn_read_is_shown_as_such_and_does_not_start_a_check_by_itself():
    earlier = [HumanMessage("Was liegt bei Anna?"), *_workspace_read(), AIMessage("Zwei Freigaben.")]

    evidence = await _evidence([*earlier, HumanMessage("Und sonst?"), *_workspace_read("w2"), AIMessage("Nichts.")])
    from_memory, _ = await _finalize([*earlier, HumanMessage("Danke"), AIMessage("Gern.")])

    assert len(evidence.records) == 1
    assert evidence.earlier_records == evidence.records
    assert from_memory.pending_check is None


async def test_an_absence_an_earlier_read_covers_counts_as_covered():
    reply = json.dumps(
        {
            "absences": [
                {
                    "statement": "Sonst liegt nichts bei Anna.",
                    "read_in": ["project-approvals-list"],
                    "not_read": "none",
                }
            ],
            "findings": [],
        }
    )
    earlier = f"project-approvals-list (read): {APPROVALS}"

    remembered = parse_reply(reply, Evidence(question="", answer="", earlier_records=[earlier]))
    unread = parse_reply(reply, Evidence(question="", answer=""))

    assert remembered is not None and unread is not None
    assert remembered.findings == () and remembered.level == "high"
    assert [finding.problem for finding in unread.findings] == ["uncovered"]

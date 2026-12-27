from __future__ import annotations

import json

import pytest
from agent_testing.deep_turn import ScriptedModel
from agent_testing.deep_turn import settle
from langchain.agents import create_agent
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.checkpoint.memory import InMemorySaver

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.citations.entries import DROPPED_CITATION_MARKER
from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.core.deep.middleware.settle import AnswerSettleMiddleware
from agent.core.ledger import answer_fields
from agent.core.models import ConversationState
from agent.turn.response import build_result

PASSAGE_A = "Brandabschnitte dürfen eine Nettogrundfläche von höchstens 1.200 m² aufweisen."
PASSAGE_B = "Die Luftschalldämmung zwischen Wohnungen muss mindestens 55 dB betragen."
SOURCES = "**Quellen:**\n- [1] rl2.pdf, p.3\n- [2] rl5.pdf, p.7"
CHECK = (
    ":::check\n"
    "| Anforderung | Nachweis | Status | Fundstelle |\n"
    "|---|---|---|---|\n"
    "| Luftschalldämmung ≥ 55 dB | 57 dB | erfüllt | [{b}] |\n"
    "| Brandabschnitt ≤ 1.200 m² | 1.150 m² | erfüllt | [{a}] |\n"
    ":::"
)
PROCEDURE = (
    ":::procedure\n"
    "1. Einreichung beim Magistrat [{a}] :current\n"
    "   :::details[Unterlagen]\n"
    "   - Einreichplan\n"
    "   :::\n"
    "2. Bauverhandlung **binnen sechs Wochen** [{b}]\n"
    ":::"
)
QUOTE = f"> „{PASSAGE_A}“ [{{a}}]"
TOPIC = "---\ntopic: Brandschutz und Schall\n---\n"
RULING = "verdict: 1.200 m² | Größter Brandabschnitt | OIB-Richtlinie 2, Punkt 3.1\n\n"
DRAWING = '```mermaid\nflowchart TD\n  E["Einreichung"] --> V{"Vollständig?"}\n```'
TABLE = "| Kriterium | Status | Fundstelle |\n|---|---|---|\n| Stützen | erfüllt | [1] |"
TASKS = "- [x] Einreichplan\n- [ ] Brandschutzkonzept nachreichen"


@pytest.fixture(autouse=True)
def card_registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


def _sources() -> SourceRegistry:
    registry = SourceRegistry()
    entry = SourceEntry(citation_key="rl2.pdf, p.3", title="OIB-RL 2", chunk_text=PASSAGE_A, clause="3.1")
    registry.add(entry)
    registry.add(SourceEntry(citation_key="rl5.pdf, p.7", chunk_text=PASSAGE_B, source_type="knowledge_layer"))
    return registry


def _answer(a: str = "1", b: str = "2") -> str:
    blocks = "\n\n".join(block.format(a=a, b=b) for block in (CHECK, PROCEDURE, QUOTE))
    return (
        f"Die Trennwand erfüllt die Anforderung [{b}]; der Abschnitt bleibt unter der Grenze [{a}].\n\n"
        f"{blocks}\n\nEnergieklasse :energy-class[B].\n\n{SOURCES}"
    )


async def test_directive_blocks_and_their_citations_reach_the_reader_intact():
    settled = await settle(TOPIC + _answer(), _sources())

    for block in (CHECK, PROCEDURE, QUOTE):
        assert block.format(a="1", b="2") in settled.content
    assert ":energy-class[B]" in settled.content
    assert settled.final.quotes_verified is True and settled.final.citation_grounded is True


async def test_a_dropped_citation_leaves_the_blocks_as_written():
    settled = await settle(TOPIC + _answer().replace("Anforderung [2];", "Anforderung [3];"), _sources())

    assert "Anforderung;" in settled.content and DROPPED_CITATION_MARKER not in settled.content
    for block in (CHECK, PROCEDURE, QUOTE):
        assert block.format(a="1", b="2") in settled.content


async def test_a_quote_inside_a_directive_is_verified_against_the_source():
    invented = "Brandabschnitte dürfen eine Nettogrundfläche von höchstens 2.400 m² und zwei Geschoße umfassen."
    settled = await settle(TOPIC + _answer().replace(PASSAGE_A, invented), _sources())

    assert settled.final.quotes_verified is False and settled.final.unverified_quote_count == 1


async def test_the_drawing_the_table_and_the_task_list_reach_the_reader_intact():
    blocks = f"{DRAWING}\n\n{TABLE}\n\n{TASKS}"
    answer = f"Tragende Bauteile brauchen **R 90** [1].\n\n{blocks}\n\n**Quellen:**\n- [1] rl2.pdf, p.3"
    settled = await settle(TOPIC + answer, _sources())

    for block in (DRAWING, TABLE, TASKS):
        assert block in settled.content
    assert "topic:" not in settled.content


async def test_a_direct_answer_is_unwrapped_by_its_derived_kind_and_a_walkthrough_keeps_its_block():
    check = CHECK.format(a="1", b="2")
    answer = f"Der Abschnitt bleibt unter der Grenze [1][2].\n\n{check}\n\n{SOURCES}"

    direct = await settle(answer, _sources())
    walkthrough = await settle(TOPIC + answer, _sources())

    assert direct.kind == "direct" and ":::check" not in direct.content
    assert direct.final.dialect_repairs == ({"repair": "unwrap_over_budget", "name": "check"},)
    assert walkthrough.kind == "walkthrough" and check in walkthrough.content


async def test_each_quote_line_is_stamped_and_the_stamps_travel_to_the_turn_result():
    invented = "Brandabschnitte dürfen höchstens zwei Geschoße und 2.400 m² umfassen, sagt die Richtlinie."
    answer = f"Die Grenze ist **1.200 m²** [1].\n\n> „{PASSAGE_A}“ [1]\n\n> „{invented}“ [1]\n\n{SOURCES}"
    settled = await settle(RULING + answer, _sources())

    verbatim, not_found = settled.final.quote_stamps
    assert verbatim["status"] == "verbatim" and verbatim["number"] == 1 and verbatim["clause"] == "3.1"
    assert not_found == {"text": invented, "status": "not_found"}
    fields = answer_fields(settled.final, turn_sources=[], turn_measurements=[], measurement_grounded=False)
    result = build_result(ConversationState(messages=[], quote_stamps=fields["quote_stamps"]), [], "m1")
    assert [stamp.status for stamp in result.quote_stamps] == ["verbatim", "not_found"]


async def test_a_ruling_gets_its_verdict_in_the_masthead_and_the_kind_from_code():
    settled = await settle(RULING + "Höchstens **1.200 m²** je Brandabschnitt [1].\n\n" + SOURCES, _sources())

    meta = settled.final.answer_meta
    assert meta["kind"] == "ruling" == settled.kind
    assert meta["verdict"]["value"] == "1.200 m²"
    assert meta["verdict"]["reference"] == {"document": "OIB-Richtlinie 2", "section": "Punkt 3.1"}


def _empty_search() -> list[BaseMessage]:
    search = AIMessage("", tool_calls=[{"id": "k1", "name": "knowledge_search", "args": {"query": "HWB"}}])
    return [search, ToolMessage("No results.", tool_call_id="k1", name="knowledge_search")]


async def test_a_ruling_whose_lookups_found_nothing_ships_without_its_verdict_instead_of_failing(monkeypatch):
    from agent.common import data_source_registry

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    settled = await settle(
        RULING + "Ihre Checkliste nennt einen HWB unter 25 kWh/m²a.", SourceRegistry(), turn=_empty_search()
    )

    assert settled.kind == "ruling" and settled.final.lookup_found_nothing
    assert "verdict" not in (settled.final.answer_meta or {})
    assert (settled.final.answer_meta or {}).get("kind") == "ruling"
    assert "HWB unter 25 kWh/m²a" in settled.content


async def test_sources_of_an_earlier_turn_do_not_back_an_answer_that_cites_none_of_them(monkeypatch):
    from agent.common import data_source_registry

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    unbacked = RULING + "Ihre Checkliste nennt einen HWB unter 25 kWh/m²a."
    backed = RULING + f"Höchstens **1.200 m²** je Brandabschnitt [1].\n\n{SOURCES}"

    nothing_cited = await settle(unbacked, _sources(), turn=_empty_search())
    earlier_cited = await settle(backed, _sources(), turn=_empty_search())

    assert nothing_cited.final.lookup_found_nothing
    assert "verdict" not in (nothing_cited.final.answer_meta or {})
    assert not earlier_cited.final.lookup_found_nothing
    assert earlier_cited.final.answer_meta["verdict"]["value"] == "1.200 m²"


async def test_a_source_read_in_this_turn_keeps_the_note_away_even_when_a_later_lookup_is_empty(monkeypatch):
    from agent.citations.session import begin_turn_capture
    from agent.citations.session import end_turn_capture
    from agent.citations.session import record_turn_capture
    from agent.common import data_source_registry

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    registry = _sources()
    token = begin_turn_capture()
    try:
        record_turn_capture(registry.all_sources())
        settled = await settle("Ihre Checkliste nennt einen HWB.", registry, turn=_empty_search())
    finally:
        end_turn_capture(token)

    assert not settled.final.lookup_found_nothing


def _model_read(status: str) -> list[BaseMessage]:
    call = {"name": "cad-read", "input": {"view": "elements", "types": ["Stair"]}}
    read = AIMessage("", tool_calls=[{"id": "r1", "name": "call_operation", "args": call}])
    rows = ToolMessage(
        "Treppenlauf_003: Höhe 4,2", tool_call_id="r1", name="call_operation", artifact={"settled": {"status": status}}
    )
    return [read, rows]


@pytest.mark.parametrize(("status", "found_nothing"), [("ok", False), ("error", True)])
async def test_an_answer_read_off_the_open_model_is_not_labelled_as_general_knowledge(
    monkeypatch, status, found_nothing
):
    from agent.common import data_source_registry

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    turn = [*_empty_search(), *_model_read(status)]

    settled = await settle("Treppenlauf_003 ist 4,2 m hoch.", SourceRegistry(), turn=turn)

    assert settled.final.lookup_found_nothing is found_nothing


async def test_an_answer_of_a_turn_that_read_the_project_s_open_work_is_not_labelled_as_general_knowledge(monkeypatch):
    from agent.common import data_source_registry
    from agent.core import retrieval_attempts

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    monkeypatch.setattr(retrieval_attempts, "_read_open_work", lambda: True)

    settled = await settle("Offen ist die Treppe.", SourceRegistry(), turn=_empty_search())

    assert settled.final.lookup_found_nothing is False


async def test_a_landed_patch_still_reports_the_fake_citation_the_first_pass_removed():
    passage = (
        "Vorher steht ein Satz über Geländer. Die lichte Durchgangshöhe von Treppen muss mindestens 2,10 m "
        "betragen. Danach ein Satz über Podeste."
    )
    registry = SourceRegistry()
    registry.add(SourceEntry(citation_key="oib.pdf, p.3", chunk_text=passage, source_type="knowledge_layer"))
    correct = "Die lichte Durchgangshöhe von Treppen muss mindestens 2,10 m betragen"
    answer = (
        "Es gilt: „Die lichte Durchgangshöhe bei Treppen muss wenigstens 2,10 m betragen“ [1]. "
        "Außerdem gilt etwas Erfundenes [2].\n\n## Quellen\n- [1] oib.pdf, p.3\n- [2] erfunden.pdf, p.9\n"
    )

    async def patch(text: str, passage: str) -> str | None:
        return correct

    settled = await settle(answer, registry, patch=patch)

    assert f"„{correct}“" in settled.content
    assert 2 in [entry["number"] for entry in settled.final.removed_citations]


async def test_history_keeps_the_models_form_with_the_corrected_citations(card_registry):
    card = '```card\n{"type": "ifc_model_picker", "title": "Welches Modell möchten Sie öffnen?"}\n```'
    written = TOPIC + f"Die Wand hält [2]; der Abschnitt [9] bleibt darunter [1].\n\n{card}\n\n{SOURCES}"
    model = ScriptedModel(messages=iter([AIMessage(written)]))
    graph = create_agent(model, tools=[], middleware=[AnswerSettleMiddleware()], checkpointer=InMemorySaver())
    from agent.citations.session import reset_session_registry
    from agent.citations.session import set_session_registry

    token = set_session_registry(_sources())
    try:
        config = {"configurable": {"thread_id": "h"}}
        await graph.ainvoke({"messages": [HumanMessage("?")]}, config=config)
        values = (await graph.aget_state(config)).values
    finally:
        reset_session_registry(token)

    kept = values["messages"][-1].content
    shown = values["answer_result"]["content"]
    assert kept.startswith(TOPIC) and card in kept, "the model reads its own form back"
    assert "[9]" not in kept and "[9]" not in shown, "the citation correction is in both"
    assert not shown.startswith("topic:") and "```card" not in shown
    assert "[[card:1]]" in shown and [c["type"] for c in card_registry.snapshot()] == ["ifc_model_picker"]
    json.dumps(values["answer_result"])


async def test_the_judges_evidence_is_kept_for_the_stage_after_the_answer():
    settled = await settle(RULING + f"Die Grenze [1].\n\n> „{PASSAGE_A}“ [1]\n\n{SOURCES}", _sources())

    evidence = json.loads(json.dumps(settled.evidence))
    assert evidence["question"] == "?"
    assert PASSAGE_A in [passage["text"] for passage in evidence["passages"]]
    assert PASSAGE_A in evidence["quotes_found"] and evidence["quotes_not_found"] == []
    assert evidence["confidence_reason"] == ""


async def test_a_follow_up_lands_its_place_on_the_page_an_earlier_turn_looked_at(card_registry):
    plan = {"id": "11111111-0000-4000-8000-000000000001", "name": "Grundriss_EG.pdf", "shelf": "stored"}
    follow_up = "Die Tür daneben :place[A]{page=2 x=0.3 y=0.2 w=0.05 h=0.1} ist T30."
    model = ScriptedModel(messages=iter([AIMessage("Der Grundriss zeigt zwei Türen."), AIMessage(follow_up)]))
    graph = create_agent(model, tools=[], middleware=[AnswerSettleMiddleware()], checkpointer=InMemorySaver())
    config = {"configurable": {"thread_id": "follow-up"}}
    look = {"origin": "look", "page": 2, "frame": "page", "scope": "overview", "revision_id": "v1"}
    card_registry.hold("look", {"document": plan, "item": look})
    await graph.ainvoke({"messages": [HumanMessage("Welche Türen hat der Plan?")]}, config=config)

    later = CardRegistry()
    token = set_card_registry(later)
    try:
        await graph.ainvoke({"messages": [HumanMessage("Und die daneben?")]}, config=config)
    finally:
        reset_card_registry(token)

    [card] = [card for card in later.snapshot() if card["type"] == "look"]
    [door] = card["items"]
    assert card["document"] == plan
    assert (door["letter"], door["page"], door["revision_id"]) == ("A", 2, "v1")


NAMES = ("Einreichplan", "Baubeschreibung", "Statik", "Brandschutz", "Energieausweis", "Lageplan", "Gutachten")
LISTING = "7 files in /Projekt:\n" + "\n".join(f"{name}.pdf" for name in NAMES)


def _listed_turn():
    from langchain_core.messages import ToolMessage

    from agent.common.tool_facts import ToolFacts
    from agent.common.tool_facts import with_facts

    door = {"name": "files-browse", "input": {"how": "tree", "path": "/Projekt"}}
    listing = AIMessage("", tool_calls=[{"id": "l1", "name": "call_operation", "args": door}])
    facts = ToolFacts(from_door=True, evidence=LISTING)
    return [listing, ToolMessage(LISTING, tool_call_id="l1", name="call_operation", artifact=with_facts(None, facts))]


async def test_an_answer_from_the_file_listing_alone_is_no_lookup_that_found_nothing():
    settled = await settle("The project contains 7 files, all at the top level.", SourceRegistry(), turn=_listed_turn())

    assert not settled.final.lookup_found_nothing
    assert settled.final.rests_on_records
    fields = answer_fields(settled.final, turn_sources=[], turn_measurements=[], measurement_grounded=False)
    assert fields["answer_lookup_found_nothing"] is False and fields["answer_rests_on_records"] is True


async def test_a_passage_search_that_found_nothing_still_ships_the_warning_beside_a_listing(monkeypatch):
    from langchain_core.messages import ToolMessage

    from agent.common import data_source_registry

    monkeypatch.setattr(data_source_registry, "_tool_source_map", {"knowledge_search": "knowledge_layer"})
    search = AIMessage("", tool_calls=[{"id": "k1", "name": "knowledge_search", "args": {"query": "HWB"}}])
    found = ToolMessage("No results.", tool_call_id="k1", name="knowledge_search")

    alone = await settle("Der HWB liegt bei 25 kWh/m²a.", SourceRegistry(), turn=[search, found])
    beside = await settle("Der HWB liegt bei 25 kWh/m²a.", SourceRegistry(), turn=[*_listed_turn(), search, found])

    for settled in (alone, beside):
        assert settled.final.lookup_found_nothing
        assert not settled.final.rests_on_records

from __future__ import annotations

import json
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest
from agent_testing.deep_turn import KB_RESULT
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.cards import registry as registry_module
from agent.cards.card_examples import CARD_EXAMPLES
from agent.core.deep.middleware.settle import SettleModels

pytestmark = pytest.mark.usefixtures("kb_source")

SOURCES = "\n\n## Sources\n[1] OIB-330.pdf, p.12"
FABRICATED = "Die Richtlinie fordert „Treppen muessen mit einer automatischen Loeschanlage ausgestattet sein“ [1]."
VERBATIM = "Es gilt: „Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen“ [1]."
MISQUOTED = (
    "Vorweg: Treppen sind Fluchtwege. Es gilt: „Die lichte Durchgangshoehe bei Treppen muss wenigstens 2,10 m "
    "betragen“ [1]. Danach folgt die Breite."
)
CORRECT = "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen"


@tool(description="Search the internal knowledge base (returns KB-format results).")
def knowledge_search(query: str) -> str:
    return KB_RESULT


def _patch_llm(reply: str = CORRECT) -> MagicMock:
    llm = MagicMock()
    llm.ainvoke = AsyncMock(return_value=AIMessage(content=reply))
    return llm


async def _turn(answer: str, *, patch_llm=None, repair_pass: bool = True):
    script = [tool_call("knowledge_search", {"query": "Treppe"}), AIMessage(answer + SOURCES)]
    models = SettleModels(card_repair=patch_llm, repair_pass=repair_pass)
    return await run_deep_turn(script, [knowledge_search], question="Treppenhoehe?", models=models)


async def test_a_misremembered_quote_is_corrected_in_place_and_nothing_else_moves():
    patch_llm = _patch_llm()
    turn = await _turn(MISQUOTED, patch_llm=patch_llm)

    expected = MISQUOTED.replace("bei Treppen muss wenigstens", "von Treppen muss mindestens")
    assert turn.answer.startswith(expected)
    assert turn.answer_result["content"].startswith(expected)
    assert turn.answer_result["answer_quotes_verified"] is True
    assert patch_llm.ainvoke.await_count == 1


async def test_a_quote_no_passage_comes_close_to_stays_as_written_and_flagged():
    patch_llm = _patch_llm()
    turn = await _turn(FABRICATED, patch_llm=patch_llm)

    assert "Loeschanlage" in turn.answer
    assert turn.answer_result["answer_quotes_verified"] is False
    assert patch_llm.ainvoke.await_count == 0


async def test_a_correction_the_passage_does_not_hold_is_refused():
    turn = await _turn(MISQUOTED, patch_llm=_patch_llm(CORRECT.replace("2,10", "2,50")))

    assert "wenigstens 2,10 m" in turn.answer and "2,50" not in turn.answer
    assert turn.answer_result["answer_quotes_verified"] is False


async def test_a_clean_answer_costs_no_extra_call():
    patch_llm = _patch_llm()
    turn = await _turn(VERBATIM, patch_llm=patch_llm)

    assert turn.answer_result["answer_quotes_verified"] is True
    assert patch_llm.ainvoke.await_count == 0


async def test_switched_off_ships_the_quote_unpatched_and_flagged():
    patch_llm = _patch_llm()
    turn = await _turn(MISQUOTED, patch_llm=patch_llm, repair_pass=False)

    assert "wenigstens 2,10 m" in turn.answer
    assert turn.answer_result["answer_quotes_verified"] is False
    assert patch_llm.ainvoke.await_count == 0


async def test_without_a_small_model_the_repair_is_off():
    turn = await _turn(MISQUOTED)

    assert "wenigstens 2,10 m" in turn.answer
    assert turn.answer_result["answer_quotes_verified"] is False


async def test_a_card_the_validator_refuses_is_rewritten_by_the_small_model():
    fixed = CARD_EXAMPLES["building_section"]
    broken = {**fixed, "storeys": "EG, 1.OG"}
    small = _patch_llm(json.dumps(fixed))
    token = registry_module.set_card_registry(registry := registry_module.CardRegistry())
    try:
        await _turn(f"{VERBATIM}\n\n```card\n{json.dumps(broken)}\n```", patch_llm=small)
    finally:
        registry_module.reset_card_registry(token)

    assert [card["type"] for card in registry.snapshot()] == ["building_section"]
    assert small.ainvoke.await_count == 1

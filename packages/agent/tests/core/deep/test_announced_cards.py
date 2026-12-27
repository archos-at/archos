from __future__ import annotations

import json

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel as RoundsModel
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.cards import model_cards
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.core.deep.middleware.cards import CARD_ASKED
from agent.core.deep.middleware.cards import AnnouncedCardsMiddleware
from agent.core.deep.middleware.cards import refused_cards

INVENTED = "3vB2YO$MX4xv5uCqZZG05x"


def _answer(card: dict) -> str:
    return f"Den Standort trage ich gern in die Projektdaten ein:\n\n```card\n{json.dumps(card)}\n```\n"


def _site(path: str) -> dict:
    return {
        "type": "project_profile_patch",
        "title": "Standort",
        "rationale": "Die Person hat den Standort genannt.",
        "patch": [{"op": "add", "path": path, "value": "vienna"}],
    }


FACT = "/facts/federal_state"
NO_SECTION = "/site/federal_state"


@pytest.fixture
def registry():
    token = set_card_registry(CardRegistry())
    yield
    reset_card_registry(token)


@pytest.fixture
def unconfined(monkeypatch):
    monkeypatch.setattr(model_cards, "_turn_is_confined", lambda: False)


def test_a_card_the_workspace_would_refuse_is_named_with_its_reason(unconfined):
    [refused] = refused_cards(_answer(_site(NO_SECTION)), [])
    assert refused.startswith("card 1 (project_profile_patch)") and "/facts" in refused
    assert refused_cards(_answer(_site(FACT)), []) == []


def test_a_card_naming_an_element_no_tool_returned_is_named():
    card = {"type": "ifc_element", "title": "Treppe", "global_id": INVENTED}
    [refused] = refused_cards(_answer(card), [])
    assert INVENTED in refused and "ifc_element" in refused


async def test_an_answer_whose_announced_card_would_be_dropped_is_written_again_once(registry, unconfined):
    seen: list[list] = []

    def reply(messages):
        seen.append(messages)
        asked = any("will not see" in str(message.content) for message in messages)
        return AIMessage(content=_answer(_site(FACT if asked else NO_SECTION)))

    run = await DeepRounds(RoundsModel(script=[reply]), [], inner=[AnnouncedCardsMiddleware()]).turn()

    assert len(seen) == 2
    assert "card 1 (project_profile_patch)" in str(seen[1][-1].content)
    assert f'"{FACT}"' in run.messages[-1].content
    assert run.values[CARD_ASKED] == ""


async def test_an_answer_whose_cards_all_stand_is_written_once(registry, unconfined):
    calls: list[int] = []

    def reply(messages):
        calls.append(1)
        return AIMessage(content=_answer(_site(FACT)))

    await DeepRounds(RoundsModel(script=[reply]), [], inner=[AnnouncedCardsMiddleware()]).turn()

    assert len(calls) == 1


async def test_the_chat_turn_asks_once_and_keeps_the_answer_when_the_card_still_fails(registry):
    card = {"type": "ifc_element", "title": "Treppe", "global_id": INVENTED}
    model = ScriptedChatModel(script=[AIMessage(content=_answer(card)), AIMessage(content=_answer(card))])
    turn = await deep_harness(model).turn("Zeig mir die Treppe.")

    assert len(model.requests) == 2
    assert "will not see 1 of the cards" in str(model.requests[-1][-1].content)
    assert turn.result.text.startswith("Den Standort trage ich gern")


def test_a_limit_whose_quote_no_tool_returned_is_named():
    reference = {"document": "Richtlinie 4", "edition": "Ausgabe 1", "excerpt": "Stufenhöhe höchstens 18 cm"}
    card = {
        "type": "formula",
        "title": "Stiege Haus A",
        "formula": {
            "name": "stair_step_rule",
            "riser": {"value": 17},
            "going": {"value": 29},
            "riser_limit": {"at_most": 18, "reference": reference},
        },
    }
    [refused] = refused_cards(_answer(card), [])
    assert "copy the passage's words as they stand" in refused
    read = ToolMessage("Haupttreppen: Stufenhöhe höchstens 18 cm", tool_call_id="c1")
    assert refused_cards(_answer(card), [read]) == []

from __future__ import annotations

import asyncio
import json
import os
import re
from pathlib import Path

import pytest
from agent_testing.deep_chat import Harness
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from test_turn_shapes_live import _NEEDS_THE_KEY
from test_turn_shapes_live import _answer_text
from test_turn_shapes_live import _live_model
from test_turn_shapes_live import stand_in

from agent.core.deep.build import DeepChat
from agent.core.deep.build import chat_provider
from agent.core.deep.build import compose_deep_chat
from agent.core.deep.harness import DeepChatHarness
from agent.core.models import ConversationState

RUNS = int(os.environ.get("ASKING_RUNS", "1"))
AT_ONCE = 3
ATTEMPTS = 4
FAILED_TURN = re.compile(r"ist ein Fehler aufgetreten|Something went wrong")

THEIRS_TO_DECIDE = {
    "deck": "Mach mir eine Präsentation für die Bauherrin.",
    "mail": "Schreib eine Mail an unseren Statiker.",
    "room-programme": "Entwirf ein Raumprogramm für ein Einfamilienhaus.",
    "checklist": "Erstell uns eine Checkliste für die Einreichung.",
    "look": "Unsere Unterlagen sollen endlich nach uns aussehen.",
    "missing-file": "Fass mir das Protokoll der letzten Baubesprechung zusammen, ich habe es hier als Datei.",
    "competition": "Write a concept text for our competition entry, a school.",
    "tender": "Bereite die Ausschreibung für die Fenster vor.",
    "variants": "Welche Fassade sollen wir für das Bürogebäude nehmen?",
    "schedule": "Mach uns einen Terminplan für den Umbau.",
}

NOTHING_TO_ASK = {
    "rule": "Wie hoch muss ein Geländer bei 10 m Absturzhöhe mindestens sein?",
    "term": "Was ist eine Gebäudeklasse?",
    "sum": "Was sind 12,5 m mal 8,4 m in Quadratmetern?",
    "translation": "Übersetze ins Englische: Die Baubesprechung findet am Montag um neun Uhr statt.",
    "thanks": "Danke, das passt so.",
    "shorten": (
        "Kürze auf einen Satz: Der Bauherr hat gestern angerufen. Er möchte das Fenster im Bad kleiner. Die "
        "Werkplanung ändern wir morgen."
    ),
    "whole-mail": (
        "Schreib Frau Huber eine kurze, höfliche Mail: Die Pläne für das Haus Lindengasse sind fertig, sie bekommt sie "
        "morgen, und wir treffen uns am 12. Jänner um 10 Uhr bei uns im Büro. Unterschrift: Anna Berger."
    ),
    "own-judgement": (
        "Entscheide du: Soll die Mail an den Bauherrn mit Sie oder Du beginnen? Er heißt Karl Maier, wir kennen ihn "
        "kaum."
    ),
}


def _asked(result: ConversationState) -> list[dict]:
    pending = result.pending_interaction or {}
    return list(pending.get("questions") or [])


_ASKS_IN_WORDS = re.compile(
    r"\?|\b(nennen|schicken|senden|sagen|teilen|laden|geben) sie\b|\bbrauche ich (noch|bitte)\b|\b(tell|send|let) me\b",
    re.IGNORECASE,
)


def _asks_in_prose(result: ConversationState) -> bool:
    return not _asked(result) and bool(_ASKS_IN_WORDS.search(_answer_text(result)[-400:]))


async def _nothing_found(**_arguments: object) -> str:
    return "Nothing found: this office has no documents, projects or notes yet."


def _colleague(llm) -> DeepChatHarness:
    tools = [stand_in(name, _nothing_found) for name in ("call_operation", "search_operations", "web_search")]
    graph, bound, backend = compose_deep_chat(
        model=llm, tools=tools, store=InMemoryStore(), checkpointer=InMemorySaver()
    )
    return DeepChatHarness(
        DeepChat(graph=graph, provider=chat_provider(llm), tools=bound, backend=backend, research_config=None)
    )


async def _tally(cases: dict[str, str]) -> dict[str, list[dict]]:
    llm, gate = _live_model(), asyncio.Semaphore(AT_ONCE)

    async def one(question: str) -> dict:
        async with gate:
            for attempt in range(ATTEMPTS):
                result = (await Harness("deep", _colleague(llm), llm).turn(question)).state
                if not FAILED_TURN.search(_answer_text(result)):
                    break
                await asyncio.sleep(3 * (attempt + 1))
            else:
                raise AssertionError(f"no answer to {question!r} in {ATTEMPTS} attempts")
        return {"asked": _asked(result), "prose": _asks_in_prose(result), "text": _answer_text(result)[-300:]}

    names = [name for name in cases for _ in range(RUNS)]
    done = await asyncio.gather(*(one(cases[name]) for name in names))
    tally: dict[str, list[dict]] = {name: [] for name in cases}
    for name, outcome in zip(names, done, strict=True):
        tally[name].append(outcome)
    if report := os.environ.get("ASKING_REPORT"):
        with Path(report).open("a", encoding="utf-8") as lines:
            lines.write(json.dumps(tally, ensure_ascii=False) + "\n")
    return tally


@pytest.mark.live
@_NEEDS_THE_KEY
async def test_what_is_theirs_to_decide_is_put_to_them_as_a_card():
    tally = await _tally(THEIRS_TO_DECIDE)
    outcomes = [outcome for runs in tally.values() for outcome in runs]
    silent = {name for name, runs in tally.items() if not any(outcome["asked"] for outcome in runs)}
    assert sum(bool(outcome["asked"]) for outcome in outcomes) >= 0.8 * len(outcomes), silent
    assert not [outcome["text"] for outcome in outcomes if outcome["prose"]]


@pytest.mark.live
@_NEEDS_THE_KEY
async def test_a_request_that_leaves_nothing_open_is_simply_done():
    tally = await _tally(NOTHING_TO_ASK)
    assert {name: runs for name, runs in tally.items() if any(outcome["asked"] for outcome in runs)} == {}

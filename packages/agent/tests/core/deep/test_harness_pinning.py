from __future__ import annotations

import pytest
from agent_testing.deep_chat import FakeDeepResearch
from agent_testing.deep_chat import Harness
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from agent_testing.deep_chat import legacy_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.core.deep import pinning
from agent.core.deep.pinning import PinnedHarness
from agent.core.deep.pinning import compare_arm

pytestmark = pytest.mark.usefixtures("legacy_pipeline_bypassed")


def _pair(mode: str, legacy_script: list[str], deep_script: list[str]) -> tuple[Harness, Harness, Harness]:
    legacy = legacy_harness(ScriptedChatModel(script=[AIMessage(content=t) for t in legacy_script]), FakeDeepResearch())
    deep = deep_harness(ScriptedChatModel(script=[AIMessage(content=t) for t in deep_script]))
    pinned = Harness(mode, PinnedHarness(legacy=legacy.agent, deep=deep.agent, mode=mode), deep.model)
    return pinned, legacy, deep


@pytest.mark.parametrize("arm", ["legacy", "deep"])
async def test_in_compare_exactly_one_harness_runs_a_turn_and_the_conversation_stays_on_it(monkeypatch, arm):
    monkeypatch.setattr(pinning, "compare_arm", lambda _thread: arm)
    pinned, legacy, deep = _pair("compare", ["Alt eins.", "Alt zwei."], ["Neu eins.", "Neu zwei."])

    first = await pinned.turn("Erste Frage?", thread_id="conv-compare")
    monkeypatch.setattr(pinning, "compare_arm", lambda _thread: "deep" if arm == "legacy" else "legacy")
    second = await pinned.turn("Zweite Frage?", thread_id="conv-compare")

    ran, idle = (legacy, deep) if arm == "legacy" else (deep, legacy)
    assert len(ran.model.requests) == 2 and idle.model.requests == []
    expected = ["Alt eins.", "Alt zwei."] if arm == "legacy" else ["Neu eins.", "Neu zwei."]
    assert [first.result.text, second.result.text] == expected


def test_the_compare_arm_is_a_stable_function_of_the_conversation():
    arms = {compare_arm(f"conv-{n}") for n in range(40)}
    assert arms == {"legacy", "deep"}
    assert compare_arm("conv-7") == compare_arm("conv-7")


async def test_on_deep_a_legacy_conversation_continues_with_its_prose_history():
    pinned, legacy, deep = _pair("deep", [], ["Auch in GK 5 höchstens 40 m."])
    legacy_only = Harness("legacy", legacy.agent, legacy.model)
    legacy.model.script.append(AIMessage(content="In GK 4 höchstens 40 m."))
    await legacy_only.turn("Fluchtweg in GK 4?", thread_id="conv-moved")

    run = await pinned.turn("Und in GK 5?", thread_id="conv-moved")

    assert run.result.text == "Auch in GK 5 höchstens 40 m."
    sent = [(m.type, m.content) for m in deep.model.requests[0][1:]]
    assert sent == [
        ("human", "Fluchtweg in GK 4?"),
        ("ai", "In GK 4 höchstens 40 m."),
        ("human", "Und in GK 5?"),
    ]
    assert await pinned.agent.choose("conv-moved") is deep.agent


async def test_a_conversation_on_deep_never_goes_back_to_legacy():
    pinned, legacy, deep = _pair("compare", ["Alt."], ["Neu eins.", "Neu zwei."])
    await deep.turn("Erste Frage?", thread_id="conv-deep")
    legacy.model.requests.clear()

    await pinned.turn("Zweite Frage?", thread_id="conv-deep")

    assert legacy.model.requests == []
    assert [m.content for m in deep.model.requests[-1] if isinstance(m, HumanMessage)] == [
        "Erste Frage?",
        "Zweite Frage?",
    ]


async def test_context_appended_between_turns_lands_in_the_pinned_thread():
    pinned, _legacy, deep = _pair("deep", [], ["Eins.", "Zwei."])
    await pinned.turn("Erste Frage?", thread_id="conv-context")

    await pinned.agent.append_context_message("conv-context", "Hochgeladen: plan.pdf")
    await pinned.turn("Zweite Frage?", thread_id="conv-context")

    humans = [m.content for m in deep.model.requests[-1] if isinstance(m, HumanMessage)]
    assert humans == ["Erste Frage?", "Hochgeladen: plan.pdf", "Zweite Frage?"]

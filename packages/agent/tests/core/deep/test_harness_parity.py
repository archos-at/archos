from __future__ import annotations

from langchain_core.messages import AIMessage

ANSWER = "Für Gebäudeklasse 4 beträgt die Fluchtweglänge höchstens 40 m."

SCRIPT = [
    AIMessage(content="", tool_calls=[{"name": "web_search_tool", "args": {"query": "Fluchtweg GK 4"}, "id": "c1"}]),
    AIMessage(content=ANSWER),
]


def comparable(run) -> dict:
    result = run.result
    return {
        "text": result.text,
        "run": result.run,
        "answered": result.routing_decision not in ("deep", "error"),
        "cards": result.cards,
        "job_admission_rejected": result.job_admission_rejected,
    }


async def test_a_scripted_turn_answers_on_either_harness(harness, fake_deep_research):
    chat = harness(list(SCRIPT))

    run = await chat.turn("Wie lang darf der Fluchtweg in GK 4 sein?")

    assert comparable(run) == {
        "text": ANSWER,
        "run": None,
        "answered": True,
        "cards": [],
        "job_admission_rejected": False,
    }
    assert len(chat.model.requests) == 2
    assert any(m.type == "tool" and "results: Fluchtweg GK 4" in str(m.content) for m in chat.model.requests[1])
    assert fake_deep_research.calls == []


async def test_both_harnesses_yield_comparable_turn_results(make_both):
    legacy, deep = make_both(SCRIPT)

    assert comparable(await legacy.turn("Wie lang darf der Fluchtweg in GK 4 sein?")) == comparable(
        await deep.turn("Wie lang darf der Fluchtweg in GK 4 sein?")
    )

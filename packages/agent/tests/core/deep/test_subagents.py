from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from agent_testing.grounding import grounding_hit
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import ToolMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from langchain_core.tools import tool
from pydantic import Field
from pydantic import ValidationError

from agent.cards.registry import CardRegistry
from agent.cards.registry import get_card_registry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import content_to_text
from agent.common import turn_clock
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import render_grounding_block
from agent.common.wire_v2 import StepFinishedBody
from agent.common.wire_v2 import StepStartedBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.core.deep import subagents
from agent.core.deep.middleware import delegate
from agent.core.deep.middleware.delegate import Delegated
from agent.core.deep.subagents import MAX_TOOL_CALLS
from agent.core.deep.subagents import READS_ONLY
from agent.core.deep.subagents import changes_something
from agent.core.deep.subagents import finding_of
from agent.turn.answer_stream import bound_live_prose

QUESTION = "Prüfe Fluchtwege und Geländer in der Seestadt."
ROUTES = "Fluchtwege dürfen höchstens 40 m lang sein."
RAILS = "Geländer sind ab einer Absturzhöhe von 60 cm erforderlich."
LAW = {"Fluchtweg": ("2.1", ROUTES), "Geländer": ("5.2", RAILS)}


@tool(description="Search the web.")
def web_search(query: str) -> str:
    clause, body = LAW[query]
    hit = grounding_hit(
        file_name=f"oib-rl-{clause[0]}.pdf", display_title="OIB", clause=clause, doc_class="law", body=body
    )
    return render_grounding_block(
        GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=(hit,), lanes=(), tool="web_search")
    )


WRITES: list[str] = []


@tool(description="Call a workspace operation.")
def call_operation(name: str, input: dict[str, Any] | None = None) -> str:  # noqa: A002
    WRITES.append(name)
    return "done"


def _says(name: str, args: dict[str, Any], call_id: str) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": call_id}])


def _delegates(*titles: str, call_id: str = "d1") -> AIMessage:
    parts = [{"title": title, "brief": f"Finde die Grenze: {title}"} for title in titles]
    return _says("delegate", {"assignments": parts}, call_id)


def _text(messages: list[BaseMessage]) -> str:
    return "\n".join(content_to_text(message.content) for message in messages)


def _id_in(messages: list[BaseMessage]) -> str:
    read = next(message for message in reversed(messages) if isinstance(message, ToolMessage))
    return str(read.content).split("[S", 1)[1].split("]", 1)[0]


Work = Callable[[str, list[BaseMessage]], Any]


class Office(ScriptedChatModel):
    """The chat answers from the script; a subagent, known by its assignment, from `work`."""

    work: Any = None
    helpers: list[tuple[str, list[BaseMessage], list[str]]] = Field(default_factory=list)

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        text = _text(messages)
        if "<assignment>" not in text:
            return self._reply(list(messages), kwargs)
        title = text.split("<assignment>\n", 1)[1].split("\n", 1)[0]
        names = [getattr(tool, "name", None) or tool["function"]["name"] for tool in kwargs.get("tools") or []]
        self.helpers.append((title, list(messages), names))
        reply = self.work(title, messages)
        reply = await reply if asyncio.iscoroutine(reply) else reply
        reply = reply.model_copy(update={"id": f"{title}-{len(self.helpers)}"})
        return ChatResult(generations=[ChatGeneration(message=reply)])


def looks_up(title: str, messages: list[BaseMessage]) -> AIMessage:
    if not any(isinstance(message, ToolMessage) for message in messages):
        return _says("web_search", {"query": title}, f"s-{title}")
    return AIMessage(content=f"**Grenze zu {title} gefunden** [S{_id_in(messages)}].\n- „{LAW[title][1]}“")


def _cites_both(messages: list[BaseMessage]) -> AIMessage:
    report = str(messages[-1].content)
    routes, rails = (part.split("[S", 1)[1].split("]", 1)[0] for part in report.split("## ")[1:3])
    return AIMessage(content=f"Fluchtwege höchstens 40 m [S{routes}], Geländer ab 60 cm [S{rails}].")


@pytest.fixture(autouse=True)
def _switched_on(monkeypatch):
    monkeypatch.setattr(delegate, "get_retrieval_setting", lambda key, fallback: 1)
    WRITES.clear()
    reset_registry()
    populate_from_config([{"id": "web", "name": "Web", "description": "Web.", "tools": ["web_search"]}])
    yield
    reset_registry()


def _office(script: list[AIMessage], work: Work = looks_up) -> Office:
    return Office(script=script, work=work)


def _steps(bodies: list[Any], kind: str) -> list[Any]:
    return [b.step for b in bodies if isinstance(b, StepStartedBody | StepFinishedBody) and b.step.kind == kind]


async def test_subagents_work_at_the_same_time():
    working: set[str] = set()
    together = asyncio.Event()

    async def meets(title: str, messages: list[BaseMessage]) -> AIMessage:
        working.add(title)
        if len(working) == 2:
            together.set()
        await asyncio.wait_for(together.wait(), 5)
        return AIMessage(content=f"{title} fertig.")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Beides geprüft.")], meets)
    turn = await deep_harness(office, [web_search]).turn(QUESTION)

    assert turn.result.text == "Beides geprüft."
    assert str(office.requests[1][-1].content).startswith("## Fluchtweg\nFluchtweg fertig.\n\n## Geländer\nGeländer")


async def test_a_subagent_gets_its_assignment_and_the_question_and_no_way_to_change_or_ask():
    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")])
    await deep_harness(office, [web_search, call_operation]).turn(QUESTION)

    title, messages, tools = office.helpers[0]
    assert QUESTION in _text(messages) and f"Finde die Grenze: {title}" in _text(messages)
    system = content_to_text(messages[0].content)
    assert system.startswith("<role>") and "<evidence>" in system and "<legal_method>" in system
    assert "<answer_form>" not in system
    assert set(tools) == {"web_search", "call_operation", "ls", "read_file", "glob", "grep"}


async def test_what_a_subagent_read_is_evidence_of_the_answer():
    office = _office([_delegates("Fluchtweg", "Geländer")])
    chat = deep_harness(office, [web_search])
    original = office._reply

    def reply(messages, kwargs):
        if not office.script:
            office.script.append(_cites_both(messages))
        return original(messages, kwargs)

    object.__setattr__(office, "_reply", reply)
    turn = await chat.turn(QUESTION)

    assert turn.result.text.startswith("Fluchtwege höchstens 40 m [1], Geländer ab 60 cm [2].")
    cited = {source.number: source.snippet for source in turn.result.sources}
    assert ROUTES in cited[1] and RAILS in cited[2]
    evidence = turn.state.verified_sources
    assert len(evidence) == 2


async def test_the_person_sees_each_subagent_start_and_what_it_found_and_no_word_of_its_report():
    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")])
    with bound_live_prose("m1"):
        turn = await deep_harness(office, [web_search]).turn(QUESTION)

    steps = _steps(turn.bodies, "subagent")
    assert [step.status for step in steps[:2]] == ["running", "running"]
    assert {(step.title, step.status, step.finding) for step in steps[2:]} == {
        ("Fluchtweg", "ok", "Grenze zu Fluchtweg gefunden."),
        ("Geländer", "ok", "Grenze zu Geländer gefunden."),
    }
    assert {step.brief for step in steps} == {"Finde die Grenze: Fluchtweg", "Finde die Grenze: Geländer"}
    assert {step.report for step in steps[2:]} == {f"- „{ROUTES}“", f"- „{RAILS}“"}
    told = [body.delta for body in turn.bodies if isinstance(body, TextMessageContentBody)]
    assert "".join(told) == "Fertig."
    kinds = {b.step.kind for b in turn.bodies if isinstance(b, StepFinishedBody) and b.step.subagent_run_id}
    assert kinds <= {"action", "sources", "look"}


async def test_one_that_fails_leaves_the_others_reports_standing():
    def half(title: str, messages: list[BaseMessage]) -> AIMessage:
        if title == "Geländer":
            raise RuntimeError("secret detail")
        return AIMessage(content="Höchstens 40 m.")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Teils.")], half)
    turn = await deep_harness(office, [web_search]).turn(QUESTION)

    report = str(office.requests[1][-1].content)
    assert "Höchstens 40 m." in report and subagents.FAILED in report and "secret" not in report
    assert {step.title: step.status for step in _steps(turn.bodies, "subagent")} == {
        "Fluchtweg": "ok",
        "Geländer": "error",
    }


async def test_one_that_runs_out_of_time_is_stopped_and_the_others_reports_reach_the_answer(monkeypatch):
    monkeypatch.setattr(subagents, "_seconds_left", lambda: 0.3)

    async def slow(title: str, messages: list[BaseMessage]) -> AIMessage:
        if title == "Geländer":
            await asyncio.sleep(30)
        return AIMessage(content="Höchstens 40 m.")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Teils.")], slow)
    await deep_harness(office, [web_search]).turn(QUESTION)

    report = str(office.requests[1][-1].content)
    assert "Höchstens 40 m." in report and subagents.OUT_OF_TIME in report


async def test_a_subagent_stops_before_the_turn_would_stop_its_call():
    with turn_clock.running(100):
        clock = turn_clock.current()
        assert clock is not None
        assert 0 < (subagents._seconds_left() or 0) < clock.left_for_lookups()
    assert subagents._seconds_left() is None


async def test_a_change_a_subagent_tries_never_runs():
    def writes(title: str, messages: list[BaseMessage]) -> AIMessage:
        if isinstance(messages[-1], ToolMessage):
            return AIMessage(content=f"Antwort: {messages[-1].content}")
        return _says("call_operation", {"name": "task-change", "input": {"act": "create"}}, f"w-{title}")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")], writes)
    await deep_harness(office, [web_search, call_operation]).turn(QUESTION)

    assert WRITES == []
    assert READS_ONLY in str(office.requests[1][-1].content)
    assert not changes_something({"name": "workspace__call_operation", "args": {"name": "law-lookup", "input": {}}})
    assert changes_something({"name": "workspace__call_operation", "args": {"name": "no-such-operation"}})


async def test_a_subagent_that_never_stops_searching_is_cut_off_and_still_reports():
    def endless(title: str, messages: list[BaseMessage]) -> AIMessage:
        ran = [m for m in messages if isinstance(m, ToolMessage)]
        if ran and "limit" in str(ran[-1].content).lower():
            return AIMessage(content="Nichts Weiteres.")
        return _says("web_search", {"query": "Fluchtweg"}, f"{title}-{len(ran)}")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")], endless)
    await deep_harness(office, [web_search]).turn(QUESTION)

    assert sum(1 for title, _, _ in office.helpers if title == "Fluchtweg") == MAX_TOOL_CALLS + 2
    assert "Nichts Weiteres." in str(office.requests[1][-1].content)


async def test_the_third_delegation_of_a_turn_starts_nobody():
    script = [_delegates("Fluchtweg", "Geländer", call_id=f"d{n}") for n in (1, 2, 3)]
    office = _office([*script, AIMessage(content="Fertig.")], lambda title, _: AIMessage(content="Ja."))
    await deep_harness(office, [web_search]).turn(QUESTION)

    assert len(office.helpers) == 4
    assert office.requests[3][-1].content.startswith(delegate.SPENT)


async def test_switched_off_the_model_is_never_offered_a_subagent(monkeypatch):
    monkeypatch.setattr(delegate, "get_retrieval_setting", lambda key, fallback: fallback)
    office = _office([AIMessage(content="Höchstens 40 m.")])
    await deep_harness(office, [web_search]).turn(QUESTION)

    assert "delegate" not in [payload["function"]["name"] for payload in office.tool_payloads[0]]


def test_one_part_is_no_delegation():
    with pytest.raises(ValidationError):
        Delegated.model_validate({"assignments": [{"title": "Fluchtweg", "brief": "Finde"}]})
    with pytest.raises(ValidationError):
        Delegated.model_validate({"assignments": [{"title": " ", "brief": "Finde"}] * 2})


@pytest.mark.parametrize(
    ("report", "finding"),
    [
        ("**Höchstens 40 m** [S3, S4].\n\nMehr", "Höchstens 40 m."),
        ("\n## Ergebnis: 60 cm [S1]\n- Zeile", "Ergebnis: 60 cm"),
        ("", ""),
    ],
)
def test_the_finding_is_the_first_line_in_plain_words(report: str, finding: str):
    assert finding_of(report) == finding


async def test_a_subagent_cannot_put_a_card_beside_an_answer_it_does_not_write():
    registries: list[Any] = []

    @tool(description="Search the web.")
    def web_search(query: str) -> str:
        registries.append(get_card_registry())
        return "Nothing found."

    def once(title: str, messages: list[BaseMessage]) -> AIMessage:
        asked = any(isinstance(message, ToolMessage) for message in messages)
        return AIMessage(content="Nichts.") if asked else _says("web_search", {"query": title}, f"s-{title}")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")], once)
    kept = set_card_registry(CardRegistry())
    try:
        await deep_harness(office, [web_search]).turn(QUESTION)
    finally:
        reset_card_registry(kept)

    assert registries == [None, None]

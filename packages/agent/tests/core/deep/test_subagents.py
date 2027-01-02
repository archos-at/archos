from __future__ import annotations

import asyncio
from collections.abc import Callable
from types import SimpleNamespace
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
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import bind_steer_inbox
from agent.common.steering import unbind_steer_inbox
from agent.common.subagent_runs import SubagentRuns
from agent.common.subagent_runs import bind_subagent_runs
from agent.common.subagent_runs import unbind_subagent_runs
from agent.common.turn_status import current_subagent
from agent.common.wire_steer import SteerAppliedBody
from agent.common.wire_v2 import StepFinishedBody
from agent.common.wire_v2 import StepStartedBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.core.deep import subagents
from agent.core.deep.middleware import delegate
from agent.core.deep.middleware.delegate import Delegated
from agent.core.deep.subagents import MAX_TOOL_CALLS
from agent.core.deep.subagents import READS_ONLY
from agent.core.deep.subagents import does_more_than_answer
from agent.core.deep.subagents import finding_of
from agent.core.deep.subagents import refusal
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


@pytest.fixture
def inbox():
    notes = SteerInbox()
    token = bind_steer_inbox(notes)
    yield notes
    unbind_steer_inbox(token)


@pytest.fixture
def runs():
    of_the_turn = SubagentRuns()
    token = bind_subagent_runs(of_the_turn)
    yield of_the_turn
    unbind_subagent_runs(token)


def _run_id() -> str:
    run_id = current_subagent()
    assert run_id is not None
    return run_id


async def test_a_note_to_one_subagent_is_read_by_it_alone_and_told_to_the_chat(inbox):
    def asked_more(title: str, messages: list[BaseMessage]) -> AIMessage:
        if title == "Fluchtweg" and not inbox.received:
            inbox.offer(SteerNote("n1", "Nur das Erdgeschoss", subagent_run_id=_run_id()))
        return looks_up(title, messages)

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")], asked_more)
    turn = await deep_harness(office, [web_search]).turn(QUESTION)

    readers = {title for title, messages, _ in office.helpers if "Nur das Erdgeschoss" in _text(messages)}
    assert readers == {"Fluchtweg"}
    applied = [body.value.steer_id for body in turn.bodies if isinstance(body, SteerAppliedBody)]
    assert applied == ["n1"]
    report = str(office.requests[1][-1].content)
    assert report.count("The person wrote to this subagent: Nur das Erdgeschoss") == 1


async def test_a_note_its_subagent_no_longer_read_reaches_the_chat_with_the_part_it_was_about(inbox, runs):
    async def gone(title: str, messages: list[BaseMessage]) -> AIMessage:
        if title == "Fluchtweg":
            return AIMessage(content="Höchstens 40 m.")
        await asyncio.sleep(0.05)
        ended = next(run_id for run_id in runs._titles if runs.title(run_id) == "Fluchtweg")
        inbox.offer(SteerNote("n1", "Nur das Erdgeschoss", subagent_run_id=ended))
        return AIMessage(content="60 cm.")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Fertig.")], gone)
    await deep_harness(office, [web_search]).turn(QUESTION)

    assert content_to_text(office.requests[1][-1].content) == "[Fluchtweg] Nur das Erdgeschoss"


async def test_the_person_stops_one_subagent_and_the_other_reports(runs):
    async def stopped(title: str, messages: list[BaseMessage]) -> AIMessage:
        if title == "Geländer":
            assert runs.stop(_run_id())
            await asyncio.sleep(30)
        return AIMessage(content="Höchstens 40 m.")

    office = _office([_delegates("Fluchtweg", "Geländer"), AIMessage(content="Teils.")], stopped)
    turn = await deep_harness(office, [web_search]).turn(QUESTION)

    report = str(office.requests[1][-1].content)
    assert "Höchstens 40 m." in report and subagents.STOPPED in report
    steps = _steps(turn.bodies, "subagent")
    assert {step.title: step.status for step in steps} == {"Fluchtweg": "ok", "Geländer": "stopped"}


async def test_the_turn_s_own_stop_takes_its_subagents_along(runs):
    working = asyncio.Event()
    left: list[str] = []

    async def works(run_id: str) -> None:
        try:
            working.set()
            await asyncio.sleep(30)
        finally:
            left.append(run_id)

    turn = asyncio.create_task(runs.run("r1", "Fluchtweg", works("r1")))
    await working.wait()
    turn.cancel()
    with pytest.raises(asyncio.CancelledError):
        await turn
    assert left == ["r1"]
    assert not runs.stop("r1")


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
    assert not does_more_than_answer({"name": "workspace__call_operation", "args": {"name": "law-lookup", "input": {}}})
    assert does_more_than_answer({"name": "workspace__call_operation", "args": {"name": "no-such-operation"}})


@pytest.mark.parametrize("act", ["preview", "withdraw", "reveal", "show", "apply"])
def test_a_subagent_cannot_act_on_the_person_s_archicad(act: str):
    call = {"name": "workspace__call_operation", "args": {"name": "cad-change", "input": {"act": act}}}
    assert does_more_than_answer(call)


@pytest.mark.parametrize(
    ("command", "moves"),
    [
        ("app_change_window", True),
        ("navigator_set_zoom", True),
        ("made_up", True),
        ("project_get_current_view_image", False),
    ],
)
def test_a_subagent_runs_only_commands_that_leave_the_person_s_view_alone(command: str, moves: bool):
    given = {"view": "call", "name": command}
    for asked in (given, {"body": given}):
        call = {"name": "workspace__call_operation", "args": {"name": "cad-read", "input": asked}}
        assert does_more_than_answer(call) is moves


@pytest.mark.parametrize(
    ("name", "given", "missing"),
    [
        ("cad_read", {}, "cad_read"),
        ("cad-read", {"view": "call", "name": "made_up"}, "made_up"),
        ("cad-change", {"body": {"act": "check"}}, "cad-change without a valid `act`"),
        ("cad-read", {"view": "call", "name": "navigator_set_zoom"}, None),
        ("cad-change", {"act": "preview"}, None),
        ("task-change", {"act": "create"}, None),
    ],
)
def test_a_mistyped_read_is_told_apart_from_a_change(name: str, given: dict[str, Any], missing: str | None):
    told = refusal(name, given)
    assert told == READS_ONLY if missing is None else f"there is no {missing}" in told


@pytest.mark.parametrize(
    ("asked", "at_once"),
    [(("cad-read", {"view": "elements"}), 1), (("cad-change", {"act": "check"}), 1), (("law-lookup", {}), 2)],
)
async def test_subagents_ask_the_one_cad_program_in_turn(asked: tuple[str, dict[str, Any]], at_once: int):
    running: list[int] = [0, 0]

    async def handler(_request: Any) -> ToolMessage:
        running[0] += 1
        running[1] = max(running)
        await asyncio.sleep(0.01)
        running[0] -= 1
        return ToolMessage(content="ok", tool_call_id="c")

    call = {"name": "call_operation", "args": {"name": asked[0], "input": asked[1]}, "id": "c"}
    token = bind_subagent_runs(SubagentRuns())
    try:
        gate = subagents.ReadsOnlyMiddleware()
        request = SimpleNamespace(tool_call=call)
        await asyncio.gather(*(gate.awrap_tool_call(request, handler) for _ in range(2)))
    finally:
        unbind_subagent_runs(token)
    assert running[1] == at_once


@pytest.mark.parametrize("name", ["cad-read", "workspace-search", "document-measure", "project-get", "document-look"])
def test_a_subagent_reads_what_only_answers(name: str):
    assert not does_more_than_answer({"name": "workspace__call_operation", "args": {"name": name, "input": {}}})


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

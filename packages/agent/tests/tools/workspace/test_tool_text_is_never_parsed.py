from __future__ import annotations

import copy
import json
from dataclasses import asdict
from typing import Any

import pytest
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from langchain_core.messages import AIMessage
from langchain_core.tools import StructuredTool
from pydantic import BaseModel

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.common import law_gate
from agent.common import nested_calls
from agent.common.action_rows import capturing_settled_rows
from agent.common.answer_markdown import card_fence
from agent.common.door_sources import door_sources
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.common.source_kinds import Shelf
from agent.common.turn_status import step_scope
from agent.knowledge.restricted_use import WITHHELD_NOTICE
from agent.tools.bim.measurement_sources import MeasuredElement
from agent.tools.bim.measurement_sources import MeasurementSource
from agent.tools.documents import draft_store
from agent.tools.execute import code_tools
from agent.tools.execute import tool_data
from agent.tools.execute.code_tools import CodeTools
from agent.tools.workspace import register
from agent.tools.workspace.client import RECORDS_META_KEY

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import turn_of

DOOR_ID = "2O2Fr$t4X7Zf8NOew3FLOH"
PROPOSAL_ID = "6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f"


def _hit(key: str, body: str, **changed: Any) -> GroundingHit:
    fields = {
        "citation_key": key,
        "file_name": key.split(",", maxsplit=1)[0],
        "page": 7,
        "shelf": Shelf.PROJECT,
        "collection": "proj_1",
        "doc_class": None,
        "display_title": key.split(",", maxsplit=1)[0],
        "folder_path": None,
        "clause": None,
        "score": 0.9,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": None,
        "body": body,
    }
    return GroundingHit(**{**fields, **changed})


FOUND = _hit("Brandschutzkonzept.pdf, p.7", "Fluchtwege müssen unmittelbar ins Freie führen.", clause="3.5")
READ = _hit("Baubescheid.pdf, p.2", "Die Stellplätze sind vor der Benützung herzustellen.", page=2)
LAW = _hit("BO Wien, § 106", "Die Fluchtweglänge darf höchstens 40 m betragen.", page=None, clause="§ 106")
LOOKED = _hit("EG.pdf, p.2", "Gelesen: Gangbreite 1,10 m (dimension, high)", page=2, content_type="drawing")


def _printed(tool: str, hit: GroundingHit) -> str:
    return render_grounding_block(
        GroundingBlock(preamble="Found 1 passage.", degraded_banner="", hits=(hit,), lanes=(), tool=tool)
    )


def _answer(text: str, records: dict[str, Any] | None = None, **result: Any) -> dict[str, Any]:
    return {"content": [{"type": "text", "text": text}], "_meta": {RECORDS_META_KEY: records or {}}, **result}


def _routed(body: dict[str, Any], evidence: Any = None) -> dict[str, Any]:
    text = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
    kept = json.dumps(body if evidence is None else evidence, ensure_ascii=False, separators=(",", ":"))
    return _answer(text, {"evidence": kept}, structuredContent=body)


def _refused(status: int, text: str) -> dict[str, Any]:
    return _answer(text, isError=True, structuredContent={"problem": {"status": status, "detail": text}})


MEASURED = MeasurementSource(
    headline="clearWidth",
    statement="gemessen: 0.9 m (±5 mm)",
    provenance="computed",
    value_text="0.9 m",
    tolerance_text="±5 mm",
    method="clearWidth",
    elements=(MeasuredElement(global_id=DOOR_ID, name="Tür T03", ifc_type="IfcDoor"),),
    model="haus.ifc",
)
TREE = "Einreichung/  6 documents\n  Current: Einreichplan EG Index B (2026-09-30)"
DRAWN = "File: EG.pdf, page 1\nDistance 3.20 m"
PARCELS = "File: Lageplan.dxf\n3 parcels"
COMMENT = {"authoredBy": "user", "text": "Schnitt prüfen"}
OWN_COMMENT = {"authoredBy": "agent", "text": "Die Brüstung ist zu niedrig"}

CALLS: tuple[tuple[str, dict[str, Any], dict[str, Any]], ...] = (
    (
        "knowledge-search",
        {"query": "Fluchtweg"},
        _answer(_printed("knowledge_search", FOUND), {"sources": door_sources([FOUND]), "read": {"status": "ok"}}),
    ),
    (
        "passage-read",
        {"document": "Baubescheid.pdf", "page": 2},
        _answer(_printed("read_passage", READ), {"sources": door_sources([READ]), "read": {"status": "ok"}}),
    ),
    (
        "law-lookup",
        {"instrument": "BO für Wien", "provisions": ["§ 63"]},
        _answer(_printed("law_lookup", LAW), {"sources": door_sources([LAW])}),
    ),
    (
        "document-look",
        {"document": "EG.pdf", "page": 2},
        _answer(_printed("look", LOOKED), {"sources": door_sources([LOOKED]), "read": {"status": "ok"}}),
    ),
    (
        "ifc-measure",
        {"operation": "measure", "global_id": DOOR_ID, "measure": "clearWidth"},
        _answer(
            f"Tür T03 ({DOOR_ID}): gemessen: 0.9 m (±5 mm)\n"
            "Messwerte in diesem Ergebnis: 1 value with provenance declared or measured.",
            {
                "measurements": [MEASURED.to_door()],
                "read": {"status": "ok"},
                "data": {
                    "tool": "ifc_measure",
                    "operation": "measure clearWidth",
                    "about": "Messwerte",
                    "content": {"payload": {"from": [DOOR_ID]}},
                },
            },
        ),
    ),
    (
        "drawing-measure",
        {"operation": "distance", "page": 1},
        _answer(DRAWN, {"read": {"status": "ok", "target": "EG.pdf"}, "evidence": DRAWN}),
    ),
    ("dxf-measure", {"operation": "overview"}, _answer(PARCELS, {"read": {"status": "ok"}, "evidence": PARCELS})),
    ("files-browse", {"how": "tree"}, _answer(TREE, {"read": {"status": "ok"}, "evidence": TREE})),
    (
        "comment-list",
        {"params": {"id": "doc_1"}},
        _routed({"total": 2, "items": [COMMENT, OWN_COMMENT]}, {"total": 2, "items": [COMMENT]}),
    ),
    (
        "project-member-add",
        {"params": {"id": "p1"}, "body": {"email": "lea@buero.at"}},
        _answer(
            "Proposed — the person decides. Nothing was changed.",
            {"proposal": {"id": PROPOSAL_ID, "operation": "project-member-add", "summary": "Add Lea to the project"}},
            structuredContent={
                "decision": "propose",
                "proposalId": PROPOSAL_ID,
                "operation": "project-member-add",
                "summary": "Add Lea to the project",
            },
        ),
    ),
    ("project-get", {"params": {"id": "p9"}}, _refused(404, "Project not found (HTTP 404, NOT_FOUND)")),
    ("task-list", {"params": {"id": "p1"}}, _refused(429, "Too many requests (HTTP 429, RATE_LIMITED)")),
)

FINAL = (
    "Fluchtwege führen unmittelbar ins Freie [1], höchstens 40 m lang [2]. Die Stellplätze sind vor der "
    "Benützung herzustellen [3]. Der Gang ist 1,10 m breit [4].\n\n"
    + card_fence({"type": "ifc_element", "title": "Tür T03", "global_id": DOOR_ID})
    + "\n\n**Quellen:**\n"
    "- [1] Brandschutzkonzept.pdf, p.7\n- [2] BO Wien, § 106\n- [3] Baubescheid.pdf, p.2\n- [4] EG.pdf, p.2"
)


def _without_text(answer: dict[str, Any]) -> dict[str, Any]:
    blank = copy.deepcopy(answer)
    for block in blank["content"]:
        block["text"] = "x"
    return blank


class _Call(BaseModel):
    name: str
    input: dict[str, Any] = {}


CALL_OPERATION = StructuredTool.from_function(
    coroutine=register.call_operation, name="call_operation", description="The door.", args_schema=_Call
)


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> dict[str, dict[str, Any]]:
    answers: dict[str, dict[str, Any]] = {}

    def _open(request: Any, timeout: float) -> _Response:
        sent = json.loads(request.data)
        if "params" not in sent:
            return _Response("{}")
        arguments = sent["params"]["arguments"]
        operation, given = arguments["name"], arguments["input"]
        result = answers.get(operation) or answers[f"{operation}:{given.get('view') or given.get('act')}"]
        return _Response(json.dumps({"jsonrpc": "2.0", "id": 1, "result": result}))

    monkeypatch.setattr(bff_http._opener, "open", _open)
    monkeypatch.setattr(law_gate, "law_sources_withheld", lambda **_: frozenset())
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return answers


async def _turn(answers: dict[str, dict[str, Any]], *, text: bool) -> dict[str, Any]:
    answers.update({name: answer if text else _without_text(answer) for name, _, answer in CALLS})
    script = [
        tool_call("call_operation", {"name": name, "input": given}, str(index))
        for index, (name, given, _) in enumerate(CALLS)
    ]
    cards = CardRegistry()
    token = set_card_registry(cards)
    try:
        with capturing_settled_rows() as rows:
            turn = await run_deep_turn([*script, AIMessage(FINAL)], [CALL_OPERATION])
    finally:
        reset_card_registry(token)
    result = turn.answer_result or {}
    return {
        "cards": cards.snapshot(),
        "citations": [asdict(entry) for entry in turn.registry.all_sources()],
        "sources": result["verified_sources"],
        "evidence": result["evidence"],
        "work": (result["answer_meta"] or {}).get("work"),
        "measured": result["answer_measurement_grounded"],
        "rows": [{key: value for key, value in row.items() if key not in ("call_id", "elapsed_ms")} for row in rows],
        "rate_limited": register.RATE_LIMITED in [message.content for message in turn.messages],
    }


async def test_a_turn_is_the_same_when_every_door_text_says_x(door) -> None:
    said = await _turn(door, text=True)
    blank = await _turn(door, text=False)

    assert ", ".join(part for part in said if blank[part] != said[part]) == ""

    assert {card["type"] for card in said["cards"]} >= {"operation_proposal", "ifc_element"}
    assert len(said["citations"]) == 4 and len(said["sources"]) >= 4
    assert [record.split(":")[0] for record in said["evidence"]["records"]] == [
        "drawing_measure (read)",
        "dxf_measure (read)",
        "list_files (read)",
        "comment-list (read)",
    ]
    assert [offer.split(":")[0] for offer in said["evidence"]["offers"]] == ["project-member-add (proposed)"]
    assert OWN_COMMENT["text"] not in json.dumps(said["evidence"], ensure_ascii=False)
    assert said["work"]["proposed"][0]["ref"] == PROPOSAL_ID
    assert said["measured"] and said["rate_limited"] and len(said["rows"]) == len(CALLS)


async def _script_run(answers: dict[str, dict[str, Any]], *, text: bool) -> dict[str, Any]:
    answers.update({name: answer if text else _without_text(answer) for name, _, answer in CALLS})
    tools = CodeTools({"call_operation": CALL_OPERATION}, "conv-1")
    token = set_card_registry(CardRegistry())
    try:
        with step_scope("chat"):
            called = [await tools.call("call_operation", {"name": name, "input": given}) for name, given, _ in CALLS]
    finally:
        reset_card_registry(token)
    return {
        "proposed": tools.proposed(),
        "data": [answer["value"]["data"] and answer["value"]["data"]["result"] for answer in called if answer["ok"]],
    }


async def test_a_script_gets_the_same_data_and_proposals_when_every_door_text_says_x(door, monkeypatch) -> None:
    from langgraph.store.memory import InMemoryStore

    store = InMemoryStore()

    async def held() -> InMemoryStore:
        return store

    monkeypatch.setattr(draft_store, "get_draft_store", held)
    monkeypatch.setattr(tool_data.draft_store, "get_draft_store", held)
    monkeypatch.setattr(code_tools, "get_draft_store", held)

    said = await _script_run(door, text=True)
    blank = await _script_run(door, text=False)

    assert said["proposed"][1:] == ["- Add Lea to the project (call_operation)"]
    assert sum(data is not None for data in said["data"]) == 2
    assert blank == said


async def test_a_withheld_answer_leaves_a_script_neither_its_data_nor_its_proposal(door) -> None:
    answers = {name: answer for name, _, answer in CALLS}
    door.update(answers)
    tools = CodeTools({"call_operation": CALL_OPERATION}, "conv-1")

    async def withholding(name: str, text: str, artifact: Any, args: Any) -> nested_calls.Grounded:
        return nested_calls.Grounded("withheld")

    with nested_calls.grounding(withholding):
        answer = await tools.call(
            "call_operation", {"name": "project-member-add", "input": {"params": {"id": "p1"}, "body": {}}}
        )

    assert answer == {"ok": True, "value": {"text": "withheld", "data": None}}
    assert tools.proposed() == []


async def test_a_restricted_passage_is_withheld_by_its_record_when_the_text_names_no_collection(door) -> None:
    records = {"sources": door_sources([FOUND]), "collections": ["proj_haus_r0123456789ab"]}
    door["knowledge-search"] = _answer("x", records)
    asked = {"name": "knowledge-search", "input": {"query": "Fluchtweg"}}

    turn = await run_deep_turn(
        [tool_call("call_operation", asked), AIMessage("Dazu fand ich nichts.")], [CALL_OPERATION]
    )
    nested: list[Any] = []

    async def scripted(code: str) -> str:
        nested.append(await CodeTools({"call_operation": CALL_OPERATION}, "conv-1").call("call_operation", asked))
        return "done"

    execute = StructuredTool.from_function(coroutine=scripted, name="execute", description="Runs code.")
    script = await run_deep_turn([tool_call("execute", {"code": "1"}), AIMessage("Dazu fand ich nichts.")], [execute])

    assert WITHHELD_NOTICE in [message.content for message in turn.messages]
    assert turn.registry.all_sources() == [] and script.registry.all_sources() == []
    assert nested == [{"ok": True, "value": {"text": WITHHELD_NOTICE, "data": None}}]

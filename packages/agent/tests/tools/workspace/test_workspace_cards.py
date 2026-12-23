from __future__ import annotations

import json
import urllib.error
import uuid
from typing import Any

import pytest
from langchain_core.tools import StructuredTool

from agent.cards.models import answer_card_adapter
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.common.tool_facts import collecting_facts
from agent.tools.execute.code_tools import CodeTools
from agent.tools.workspace import cards
from agent.tools.workspace import presenters
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import RECORDS_META_KEY
from agent.tools.workspace.client import WorkspaceError

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import turn_of

PROPOSAL_ID = str(uuid.uuid4())
PROPOSED_TEXT = "Proposed — the person decides. Nothing was changed."
DOOR = "/api/mcp"
CALL_INPUT = {"params": {"id": "p1", "folderId": "f1"}, "body": {"name": "Pläne"}}


def structured_answer(
    structured: dict[str, Any] | None,
    text: str = PROPOSED_TEXT,
    *,
    is_error: bool = False,
    records: dict[str, Any] | None = None,
) -> str:
    result: dict[str, Any] = {"content": [{"type": "text", "text": text}], "isError": is_error}
    if records is not None:
        result["_meta"] = {RECORDS_META_KEY: records}
    if structured is not None:
        result["structuredContent"] = structured
    return json.dumps({"jsonrpc": "2.0", "id": 1, "result": result})


def proposed(proposal_id: str = PROPOSAL_ID, operation: str = "folder-rename") -> dict[str, Any]:
    return {
        "decision": "propose",
        "proposalId": proposal_id,
        "summary": f"Rename ({operation})",
        "operation": operation,
    }


TOO_MANY = {"problem": {"status": 429, "code": "rate_limited"}}


class Server:
    def __init__(self) -> None:
        self.answers: list[str] = []
        self.requests: list[Any] = []

    def append(self, answer: str) -> None:
        self.answers.append(answer)

    def extend(self, answers: list[str]) -> None:
        self.answers.extend(answers)

    def open(self, request: Any, timeout: float) -> _Response:  # noqa: ARG002
        self.requests.append(request)
        if not request.full_url.endswith(DOOR):
            return _Response("{}")
        return _Response(self.answers.pop(0))


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> Server:
    fake = Server()
    monkeypatch.setattr(bff_http._opener, "open", fake.open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return fake


@pytest.fixture
def registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


async def test_a_proposed_write_puts_the_card_in_the_chat_with_the_servers_proposal_id(server, registry) -> None:
    server.append(structured_answer(proposed()))

    text = await workspace.run_call("folder-rename", CALL_INPUT)

    assert text.startswith(f"{PROPOSED_TEXT} Proposal {PROPOSAL_ID}: Rename (folder-rename).")
    assert "already sees this proposal as a card" in text and "finish now with one sentence" in text
    (card,) = registry.snapshot()
    assert card == {
        "type": "operation_proposal",
        "title": "Rename (folder-rename)",
        "operation": "folder-rename",
        "input": CALL_INPUT,
        "proposal_id": PROPOSAL_ID,
    }
    assert answer_card_adapter.validate_python(card).model_dump(exclude_none=True) == card


async def test_the_card_is_shown_without_asking_the_proposals_route_for_anything(server, registry) -> None:
    server.append(structured_answer(proposed()))

    await workspace.run_call("folder-rename", CALL_INPUT)

    paths = {request.full_url for request in server.requests}
    assert "http://bff.test/api/mcp" in paths
    assert [path for path in paths if "proposal" in path] == []


async def test_the_same_call_repeated_shows_one_card(server, registry) -> None:
    server.extend([structured_answer(proposed()), structured_answer(proposed())])

    await workspace.run_call("folder-rename", CALL_INPUT)
    await workspace.run_call("folder-rename", CALL_INPUT)

    assert len(registry.snapshot()) == 1


async def test_two_different_proposals_are_two_cards(server, registry) -> None:
    other = str(uuid.uuid4())
    server.extend([structured_answer(proposed()), structured_answer(proposed(other, "folder-delete"))])

    await workspace.run_call("folder-rename", CALL_INPUT)
    await workspace.run_call("folder-delete", {"params": {"id": "p1"}})

    assert [card["proposal_id"] for card in registry.snapshot()] == [PROPOSAL_ID, other]


@pytest.mark.parametrize(
    "answer",
    [
        pytest.param(structured_answer({"projects": [{"id": "p1"}]}, "{...}"), id="a read"),
        pytest.param(structured_answer(None, "plain text"), id="no structured content"),
        pytest.param(structured_answer({"decision": "run"}, "ran"), id="another decision"),
        pytest.param(structured_answer(proposed("prop_1"), PROPOSED_TEXT), id="an id that is not a uuid"),
        pytest.param(
            structured_answer({"decision": "propose", "proposalId": PROPOSAL_ID}), id="no operation or summary"
        ),
        pytest.param(structured_answer(proposed(), "Not allowed", is_error=True), id="a refusal"),
    ],
)
async def test_anything_but_a_proposal_emits_no_card(server, registry, answer) -> None:
    server.append(answer)

    await workspace.run_call("project-list", {})

    assert registry.snapshot() == []


async def test_only_call_emits_cards(server, registry) -> None:
    server.append(structured_answer(proposed()))

    await workspace.run_search("folder-rename")

    assert registry.snapshot() == []


async def test_a_rate_limited_door_tells_the_model_to_call_again_next_round(server, registry, monkeypatch) -> None:
    def refuse(request: Any, timeout: float) -> _Response:  # noqa: ARG001
        raise urllib.error.HTTPError(request.full_url, 429, "Too Many Requests", {}, None)

    monkeypatch.setattr(bff_http._opener, "open", refuse)

    assert await workspace.run_search("list projects") == workspace.RATE_LIMITED
    assert "next round" in workspace.RATE_LIMITED


async def test_a_rate_limited_operation_tells_the_model_to_call_again_next_round(server, registry) -> None:
    server.append(structured_answer(TOO_MANY, "x", is_error=True))

    assert await workspace.run_call("folder-rename", CALL_INPUT) == workspace.RATE_LIMITED
    assert registry.snapshot() == []


async def test_a_read_returns_the_servers_text_unchanged(server, registry) -> None:
    server.append(structured_answer({"projects": []}, '{"projects": []}'))

    text = await workspace.run_call("project-list", {})

    assert text.split("\n\nFull result (", 1)[0] == '{"projects": []}'


async def test_a_text_that_names_the_proposal_is_not_told_twice(server, registry) -> None:
    said = f"Waits for the person: Rename (folder-rename) (proposal {PROPOSAL_ID}). Nothing has changed yet."
    server.append(structured_answer(proposed(), said))

    text = await workspace.run_call("folder-rename", CALL_INPUT)

    assert text.startswith(said) and text.count(PROPOSAL_ID) == 1
    assert len(registry.snapshot()) == 1


@pytest.mark.parametrize("standing", ["done", "running", "taken_back", "failed"])
async def test_what_ran_on_the_standing_yes_is_a_card_and_never_said_to_wait(server, registry, standing) -> None:
    said = f"Done and read back as announced: Rename (folder-rename) (proposal {PROPOSAL_ID})."
    stated = {
        "id": PROPOSAL_ID,
        "operation": "folder-rename",
        "summary": "Rename (folder-rename)",
        "standing": standing,
    }
    server.append(structured_answer(proposed() | {"decision": standing}, said, records={"proposal": stated}))

    with collecting_facts() as facts:
        text = await workspace.run_call("folder-rename", CALL_INPUT)

    assert text == said
    assert facts.proposed is None and facts.evidence == said
    assert [card["proposal_id"] for card in registry.snapshot()] == [PROPOSAL_ID]


async def test_without_a_card_channel_the_proposal_still_stands_and_the_model_is_told(server) -> None:
    server.append(structured_answer(proposed()))

    text = await workspace.run_call("folder-rename", CALL_INPUT)

    assert text.startswith(PROPOSED_TEXT)
    assert "could not be shown" in text
    assert "inbox" in text


def test_a_prepared_write_is_shown_with_its_own_input() -> None:
    asked = {"params": {"id": "p", "changeId": "c"}, "query": None, "body": None}
    stated = {"id": PROPOSAL_ID, "operation": "cad-change", "summary": "Apply", "input": asked}
    shown = cards.proposal_from({"proposal": stated}, None)
    assert shown is not None and shown.input == {"params": {"id": "p", "changeId": "c"}}


def test_proposal_from_reads_only_the_documented_shape() -> None:
    stated = {"id": PROPOSAL_ID, "operation": "folder-rename", "summary": "Rename (folder-rename)"}
    shown = cards.OperationProposal(
        proposal_id=PROPOSAL_ID, operation="folder-rename", summary="Rename (folder-rename)"
    )
    assert cards.proposal_from({"proposal": stated}, None) == shown
    assert cards.proposal_from({}, proposed()) == shown
    assert cards.proposal_from({}, None) is None
    assert cards.proposal_from({"proposal": "propose"}, None) is None
    assert cards.proposal_from({"proposal": {**stated, "summary": "  "}}, None) is None


async def test_a_read_lands_in_the_retrieval_ledger_and_a_proposal_or_refusal_does_not(server, registry) -> None:
    from agent.common.turn_status import begin_lane_capture
    from agent.common.turn_status import end_lane_capture
    from agent.common.turn_status import get_lane_captures

    server.extend(
        [
            structured_answer({"projects": [{"id": "p1"}]}, '{"projects": [{"id": "p1"}]}'),
            structured_answer(proposed()),
            structured_answer(None, "Not allowed (HTTP 403, FORBIDDEN)", is_error=True),
        ]
    )
    token = begin_lane_capture()
    try:
        await workspace.run_call("project-list", {})
        await workspace.run_call("folder-rename", CALL_INPUT)
        await workspace.run_call("project-delete", {"params": {"id": "p1"}})
        hits = get_lane_captures()
    finally:
        end_lane_capture(token)

    assert [(hit["name"], hit.get("shelf")) for hit in hits] == [("project-list", presenters.WORKSPACE_SHELF)]


NEWER_ID = str(uuid.uuid4())
OLDER_ID = str(uuid.uuid4())
COMPARE_INPUT = {"params": {"id": NEWER_ID}, "body": {"older": OLDER_ID, "page": 2}}
COMPARED = {
    "regions": [
        {"page": 2, "x": 0.6, "y": 0.1, "w": 0.2, "h": 0.1, "label": "Laufbreite 1,10 m statt 1,00 m"},
        {"page": 2, "x": 0.9, "y": 0.9, "w": 0.3, "h": 0.3, "label": "Plankopf"},
        {"page": 3, "x": 0.1, "y": 0.1, "w": 0.1, "h": 0.1, "label": "another page"},
        {"page": 2, "x": 0.1, "y": 0.1, "w": 0, "h": 0.1, "label": "no area"},
    ],
    "summary": ["Treppe breiter", "Plankopf geändert"],
}


async def test_a_comparison_puts_both_pages_and_the_boxes_in_the_chat(server, registry) -> None:
    server.append(structured_answer(COMPARED, "{}"))

    text = await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    (card,) = registry.snapshot()
    assert card["type"] == "revision_compare"
    assert (card["older_id"], card["newer_id"], card["page"]) == (OLDER_ID, NEWER_ID, 2)
    assert card["summary"] == ["Treppe breiter", "Plankopf geändert"]
    assert card["changes"] == [
        {"region": [0.6, 0.1, 0.2, 0.1], "label": "Laufbreite 1,10 m statt 1,00 m"},
        {"region": [0.9, 0.9, 0.1, 0.1], "label": "Plankopf"},
    ]
    assert text.split("\n\nFull result (", 1)[0].endswith("[[card:1]].")
    assert answer_card_adapter.validate_python(card).model_dump(exclude_none=True) == card


async def test_a_comparison_carries_each_change_s_triage_so_the_card_can_order_and_fold(server, registry) -> None:
    triaged = {
        **COMPARED,
        "regions": [
            {**COMPARED["regions"][0], "triage": {"kind": "dimension", "sure": 0.9, "matters": 0.92}},
            {**COMPARED["regions"][1], "triage": {"kind": "sheet", "sure": 0.95, "matters": 0.1}},
            {
                "page": 2,
                "x": 0.2,
                "y": 0.2,
                "w": 0.1,
                "h": 0.1,
                "label": "unknown kind",
                "triage": {"kind": "x", "matters": 1},
            },
            {"page": 2, "x": 0.3, "y": 0.3, "w": 0.1, "h": 0.1, "label": "untriaged", "triage": None},
        ],
    }
    server.append(structured_answer(triaged, "{}"))

    await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    (card,) = registry.snapshot()
    assert [(change["label"], change.get("triage")) for change in card["changes"]] == [
        ("Laufbreite 1,10 m statt 1,00 m", {"kind": "dimension", "sure": 0.9, "matters": 0.92}),
        ("Plankopf", {"kind": "sheet", "sure": 0.95, "matters": 0.1}),
        ("unknown kind", None),
        ("untriaged", None),
    ]
    assert answer_card_adapter.validate_python(card).model_dump(exclude_none=True) == card


def test_the_card_knows_every_kind_the_triage_can_name() -> None:
    from typing import get_args

    from agent.cards.revision_compare_card import TriageKind
    from agent.knowledge.revision_triage import Kind

    assert set(get_args(TriageKind)) == set(get_args(Kind))


async def test_a_comparison_with_no_visible_change_still_shows_both_pages(server, registry) -> None:
    server.append(structured_answer({"regions": [], "summary": ["keine sichtbare Änderung"]}, "{}"))

    await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    (card,) = registry.snapshot()
    assert card.get("changes", []) == []
    assert card["summary"] == ["keine sichtbare Änderung"]


async def test_the_same_pair_on_the_same_page_is_one_card_and_the_model_gets_its_number_again(server, registry) -> None:
    server.extend([structured_answer(COMPARED, "{}"), structured_answer(COMPARED, "{}")])

    await workspace.run_call("document-revision-compare", COMPARE_INPUT)
    text = await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    assert len(registry.snapshot()) == 1
    assert text.split("\n\nFull result (", 1)[0].endswith("[[card:1]].")


@pytest.mark.parametrize(
    ("structured", "call_input"),
    [
        (None, COMPARE_INPUT),  # a refusal or a truncated answer carries no structured content
        ({"regions": [], "summary": []}, COMPARE_INPUT),
        (COMPARED, {"params": {"id": "not-a-uuid"}, "body": {"older": OLDER_ID, "page": 2}}),
        (COMPARED, {}),
    ],
)
async def test_anything_that_is_not_a_comparison_of_two_documents_emits_no_card(
    server, registry, structured, call_input
) -> None:
    server.append(structured_answer(structured, "{}"))

    text = await workspace.run_call("document-revision-compare", call_input)

    assert registry.snapshot() == []
    assert "[[card:" not in text


async def test_another_operation_with_the_same_result_shape_emits_no_comparison_card(server, registry) -> None:
    server.append(structured_answer(COMPARED, "{}"))

    await workspace.run_call("document-version-diff", COMPARE_INPUT)

    assert registry.snapshot() == []


def test_a_comparison_card_holds_an_address_never_image_bytes() -> None:
    card = {
        "type": "revision_compare",
        "older_id": OLDER_ID,
        "newer_id": NEWER_ID,
        "page": 1,
        "summary": ["data:image/png;base64,AAAA"],
    }
    with pytest.raises(ValueError, match="image bytes"):
        answer_card_adapter.validate_python(card)


def _action_row(emitted) -> tuple[Any, Any]:
    actions = [step for step in emitted.steps if step.kind == "action"]
    assert [step.status for step in actions][0] == "running"
    assert len(actions) == 2
    assert actions[0].id == actions[1].id
    return actions[0], actions[1]


async def test_a_call_leaves_one_workspace_row_naming_the_operation(server, registry, emitted) -> None:
    server.append(structured_answer({"projects": []}, '{"projects": []}'))

    await workspace.run_call("project-list", {})

    started, finished = _action_row(emitted)
    assert (started.verb, started.target) == ("workspace", "project-list")
    assert finished.status == "ok"
    assert finished.counts.items == 0


async def test_a_row_counts_a_whole_list(server, registry, emitted) -> None:
    server.append(structured_answer({"projects": [{"id": "p1"}, {"id": "p2"}]}, "two"))
    await workspace.run_call("project-list", {})
    assert _action_row(emitted)[1].counts.items == 2


async def test_a_row_does_not_count_one_page_as_the_whole(server, registry, emitted) -> None:
    server.append(structured_answer({"projects": [{"id": "p1"}], "nextCursor": "c2"}, "one of many"))
    await workspace.run_call("project-list", {})
    assert _action_row(emitted)[1].counts is None


async def test_a_row_does_not_count_what_a_restricted_folder_gave(server, registry, emitted, monkeypatch) -> None:
    monkeypatch.setattr(presenters, "may_name", lambda _collection: False)
    server.append(structured_answer({"projects": [{"id": "p1"}]}, "one"))

    with collecting_facts() as facts:
        facts.collections.append("restricted")
        await workspace.run_call("project-list", {})

    assert _action_row(emitted)[1].counts is None


async def test_a_proposed_write_says_it_is_a_proposal(server, registry, emitted) -> None:
    server.append(structured_answer(proposed()))

    await workspace.run_call("folder-rename", CALL_INPUT)

    finished = _action_row(emitted)[1]
    assert (finished.status, finished.proposed) == ("ok", True)


@pytest.mark.parametrize(("standing", "waits"), [("done", False), ("running", True), ("taken_back", True)])
async def test_only_what_is_done_reads_as_done(server, registry, emitted, standing, waits) -> None:
    stated = {"id": PROPOSAL_ID, "operation": "folder-rename", "summary": "Rename", "standing": standing}
    server.append(structured_answer(proposed(), f"proposal {PROPOSAL_ID}", records={"proposal": stated}))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert bool(_action_row(emitted)[1].proposed) is waits


async def test_a_refused_call_is_an_error_row(server, registry, emitted) -> None:
    server.append(structured_answer(None, "Forbidden (HTTP 403)", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].status == "error"


@pytest.mark.parametrize(
    ("error", "failure"),
    [
        (WorkspaceError("busy", status=429), "busy"),
        (WorkspaceError("away"), "unreachable"),
        (WorkspaceError("lost", answer_lost=True), "unclear"),
    ],
)
async def test_a_call_that_did_not_get_through_says_why(monkeypatch, server, emitted, error, failure) -> None:
    def fail(*_args, **_kwargs):
        raise error

    monkeypatch.setattr(workspace, "call_tool_result", fail)

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].failure == failure


@pytest.mark.parametrize("status", [403, 404])
async def test_no_access_and_not_there_are_one_reason(server, registry, emitted, status) -> None:
    server.append(structured_answer({"problem": {"status": status, "code": "X"}}, "x", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].failure == "unavailable"


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (400, "VALIDATION_ERROR"),
        (400, "CODE_MODE_ONLY"),
        (404, "UNKNOWN_OPERATION"),
        (422, "invalid_input"),
        (422, "IDEMPOTENCY_KEY_REUSED"),
    ],
)
async def test_an_input_the_door_refused_is_a_misfit(server, registry, emitted, status, code) -> None:
    server.append(structured_answer({"problem": {"status": status, "code": code}}, "Not run: x", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    finished = _action_row(emitted)[1]
    assert (finished.status, finished.failure) == ("error", "misfit")


@pytest.mark.parametrize(
    ("status", "code", "failure"),
    [
        (400, "BAD_REQUEST", None),
        (422, "NOT_A_PDF", None),
        (403, "UNKNOWN_OPERATION", "unavailable"),
        (404, "VALIDATION_ERROR", "unavailable"),
        (500, "VALIDATION_ERROR", None),
    ],
)
async def test_a_refusal_of_the_thing_itself_is_no_misfit(server, registry, emitted, status, code, failure) -> None:
    server.append(structured_answer({"problem": {"status": status, "code": code}}, "Not run: x", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].failure == failure


async def test_a_refusal_without_a_code_is_never_read_from_its_text(server, registry, emitted) -> None:
    server.append(structured_answer(None, "Not run: VALIDATION_ERROR (HTTP 400)", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].failure is None


async def test_a_refused_call_and_its_correction_name_one_operation(server, registry, emitted) -> None:
    server.append(structured_answer({"problem": {"status": 400, "code": "VALIDATION_ERROR"}}, "x", is_error=True))
    server.append(structured_answer({"projects": []}, "none"))

    await workspace.run_call("project-update", {"id": "p1", "name": "Haus A"})
    await workspace.run_call("project-update", {"id": "p1", "set": "name", "name": "Haus A"})

    refused, corrected = [step for step in emitted.steps if step.kind == "action" and step.status != "running"]
    assert refused.target != corrected.target
    assert refused.operation == corrected.operation == "project-update"


async def test_a_row_of_its_own_kind_names_its_operation_too(server, registry, emitted) -> None:
    server.append(structured_answer({"problem": {"status": 400, "code": "VALIDATION_ERROR"}}, "x", is_error=True))

    await workspace.run_call("ifc-measure", {})

    finished = _action_row(emitted)[1]
    assert (finished.verb, finished.operation, finished.failure) == ("model", "ifc-measure", "misfit")


async def test_the_calls_of_a_script_say_the_same(server, registry, emitted) -> None:
    server.append(structured_answer({"problem": {"status": 400, "code": "VALIDATION_ERROR"}}, "x", is_error=True))
    tool = StructuredTool.from_function(coroutine=workspace.call_operation, name="call_operation", description="x")

    await CodeTools({"call_operation": tool}, "c1").call("call_operation", {"name": "project-list", "input": {}})

    finished = _action_row(emitted)[1]
    assert (finished.operation, finished.failure) == ("project-list", "misfit")


async def test_an_operation_name_too_long_for_the_row_keeps_the_row(server, registry, emitted) -> None:
    server.append(structured_answer({"problem": {"status": 404, "code": "UNKNOWN_OPERATION"}}, "x", is_error=True))

    await workspace.run_call("x" * 400, {})

    assert _action_row(emitted)[1].failure == "misfit"


async def test_a_rate_limited_call_is_an_error_row(server, registry, emitted) -> None:
    server.append(structured_answer(TOO_MANY, "x", is_error=True))

    await workspace.run_call("folder-rename", CALL_INPUT)

    assert _action_row(emitted)[1].status == "error"
    assert _action_row(emitted)[1].failure == "busy"


async def test_a_comparison_read_from_the_drawings_carries_its_placement_to_the_card(server, registry) -> None:
    placed = {**COMPARED, "method": "geometry", "alignment": [1, 0, 0, 1, 0.1, -0.05]}
    server.append(structured_answer(placed, "{}"))

    await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    (card,) = registry.snapshot()
    assert card["alignment"] == [1, 0, 0, 1, 0.1, -0.05]


@pytest.mark.parametrize("alignment", [None, [1, 0, 0], ["a", 0, 0, 1, 0, 0], {"matrix": [1, 2]}])
async def test_a_comparison_without_a_usable_placement_leaves_it_off_the_card(server, registry, alignment) -> None:
    server.append(structured_answer({**COMPARED, "alignment": alignment}, "{}"))

    await workspace.run_call("document-revision-compare", COMPARE_INPUT)

    (card,) = registry.snapshot()
    assert "alignment" not in card


UNKNOWN = {"problem": {"status": 404, "code": "UNKNOWN_OPERATION"}}


@pytest.mark.parametrize("structured", [None, UNKNOWN])
async def test_a_refused_description_is_a_misfit_of_the_operation_it_asked_for(
    server, registry, emitted, structured
) -> None:
    server.append(structured_answer(structured, "view is one of list, row", is_error=True))
    server.append(structured_answer({"issues": []}, "none"))

    await workspace.run_call("describe-operation", {"name": "issue-get", "variant": "mine"})
    await workspace.run_call("issue-get", {"view": "list", "documentId": "d1"})

    refused, called = [step for step in emitted.steps if step.kind == "action" and step.status != "running"]
    assert (refused.status, refused.failure) == ("error", "misfit")
    assert refused.target == refused.operation == called.operation == "issue-get"


async def test_a_search_of_the_catalog_that_did_not_get_through_says_why(monkeypatch, server, emitted) -> None:
    def fail(*_args, **_kwargs):
        raise WorkspaceError("away")

    monkeypatch.setattr(workspace, "call_tool_result", fail)

    await workspace.run_search("folder-rename")

    finished = _action_row(emitted)[1]
    assert (finished.status, finished.operation, finished.failure) == ("error", "search-operations", "unreachable")


async def test_a_look_at_the_catalog_that_worked_draws_no_row(server, registry, emitted) -> None:
    server.append(structured_answer({"operations": []}, "0 operations"))
    server.append(structured_answer({"name": "issue-get"}, "issue-get: Read issues."))

    await workspace.run_search("issues")
    await workspace.run_call("describe-operation", {"name": "issue-get"})

    assert [step for step in emitted.steps if step.kind == "action"] == []


async def test_a_call_that_was_not_executed_is_an_error_row_of_its_own_kind(server, emitted, monkeypatch) -> None:
    monkeypatch.setattr(workspace, "_withheld", frozenset({"knowledge-search"}))

    await workspace.run_call("knowledge-search", {"query": "Treppe"})

    finished = _action_row(emitted)[1]
    assert (finished.verb, finished.status, finished.failure) == ("search", "error", None)
    assert server.requests == []


def test_a_description_is_asked_for_with_the_variant_it_names() -> None:
    given = {"name": "issue-get", "variant": "list", "field": "filters", "limit": 3}

    assert workspace.door_step_arguments("describe", given) == {
        "name": "issue-get",
        "field": "filters",
        "variant": "list",
    }

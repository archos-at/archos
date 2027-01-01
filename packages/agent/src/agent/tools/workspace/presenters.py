from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from agent import project_context
from agent.citations.handed_links import links_in
from agent.common.action_rows import ActionRow
from agent.common.door_sources import hits_from_door_sources
from agent.common.merged_routes import input_in_slots
from agent.common.merged_routes import route_of
from agent.common.steering import hold_for_steer
from agent.common.tool_facts import Awaited
from agent.common.tool_facts import note_awaited
from agent.common.tool_facts import note_citations
from agent.common.tool_facts import note_links
from agent.common.tool_facts import note_looked_at
from agent.common.tool_facts import note_proposed
from agent.common.tool_facts import noted_facts
from agent.common.turn_status import record_lane_hit
from agent.common.waiting_calls import call_may_wait
from agent.common.wire_action import ActionFailure
from agent.knowledge import files_door
from agent.knowledge import search_door
from agent.knowledge.law_lookup import door as law_door
from agent.knowledge.restricted_use import may_name
from agent.memory import notes as memory_notes
from agent.memory import presenting as memory
from agent.memory import scoped_notes

from .. import door_records
from ..bim import model_query
from ..canvas import writes as canvas_writes
from ..canvas import written as canvas_written
from ..cross_project import presenter as cross_project
from ..documents import filing_door
from ..execute.tool_data import WORKSPACE_ABOUT
from ..execute.tool_data import ToolData
from ..execute.tool_data import keep_tool_data
from ..measuring_rows import drawing_row
from ..measuring_rows import dxf_row
from ..measuring_rows import ifc_row
from ..measuring_rows import look_row
from ..measuring_rows import search_row
from . import open_model_rows
from .app_links import app_links_in
from .cards import REVISION_COMPARE_OPERATION
from .cards import OperationProposal
from .cards import emit_operation_proposal_card
from .cards import emit_revision_compare_card
from .cards import emit_task_card
from .cards import proposal_from
from .client import ToolResult
from .connector_calls import CONNECTOR_CALL
from .connector_calls import CONNECTOR_TOOL_FIND
from .connector_calls import OUTSIDE_PROVENANCE
from .connector_calls import answering_connector
from .connector_calls import asked_connector
from .connector_calls import only_manages_connectors
from .connector_calls import service_failed
from .pages import PAGE_OPERATIONS
from .pages import show_page

WORKSPACE_SHELF = "workspace"

TASK_DELEGATE_OPERATION = "task-delegate"

hold_for_steer(memory_notes.MEMORY_NOTE, TASK_DELEGATE_OPERATION)

TASK_GOAL_MAX_CHARS = 500

_PROPOSED_WITHOUT_CARD = " The proposal could not be shown with this answer; it waits in the person's inbox."

_PROPOSED_ON_CARD = (
    " The person already sees this proposal with your answer and decides there. Do not prepare or check it again: "
    "if nothing else was asked, finish now with one sentence that says what was left out and why, or what there is to "
    "decide; with neither, only that the proposal is ready. No count in it: the numbers stand in the proposal."
)


class PresenterRefusal(Exception):
    def __init__(self, message: str, *, failure: ActionFailure | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.failure: ActionFailure | None = failure


Prepare = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
Present = Callable[[ToolResult, dict[str, Any], dict[str, Any]], Awaitable[str]]
ShowCard = Callable[[ToolResult, dict[str, Any], str, dict[str, Any]], str]
Row = Callable[[dict[str, Any]], ActionRow]


@dataclass(frozen=True)
class Presenter:
    prepare: Prepare
    present: Present
    row: Row | None = None


async def _as_asked(arguments: dict[str, Any]) -> dict[str, Any]:
    return arguments


def put_on_its_card(
    proposal: OperationProposal, given: dict[str, Any] | None, text: str, outcome: dict[str, Any], *, on_card: str = ""
) -> str:
    note_proposed(proposal.summary, proposal.proposal_id)
    shown = emit_operation_proposal_card(proposal, given)
    outcome.update({"proposed": proposal.operation, "card": shown})
    return text + (on_card if shown else _PROPOSED_WITHOUT_CARD)


def _show_proposal(result: ToolResult, arguments: dict[str, Any], text: str, outcome: dict[str, Any]) -> str:
    proposal = proposal_from(result.records, result.structured)
    if proposal is None:
        return text
    if proposal.proposal_id not in text:
        text = f"{text} Proposal {proposal.proposal_id}: {proposal.summary.rstrip('.')}."
    given = input_in_slots(arguments)
    if proposal.awaited and call_may_wait():
        note_awaited(Awaited(proposal.proposal_id, proposal.operation, proposal.summary, given))
        outcome.update({"proposed": proposal.operation, "awaited": True})
        return text
    return put_on_its_card(proposal, given, text, outcome, on_card=_PROPOSED_ON_CARD)


def _record_read(
    result: ToolResult,
    arguments: dict[str, Any],
    outcome: dict[str, Any],
    *,
    title: str | None = None,
    connector_id: str | None = None,
    detail: str | None = None,
) -> None:
    if "proposed" in outcome or result.is_error:
        return
    operation = str(arguments.get("name") or "").strip()
    route = route_of(operation, arguments.get("input")) if operation else ""
    if route and not only_manages_connectors(route):
        record_lane_hit(route, title=title, detail=detail, shelf=WORKSPACE_SHELF, connector_id=connector_id)


def _count_read(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> None:
    structured = result.structured
    if "proposed" in outcome or result.is_error or not isinstance(structured, dict) or structured.get("nextCursor"):
        return
    route = route_of(str(arguments.get("name") or "").strip(), arguments.get("input"))
    items = open_model_rows.counted(route, structured)
    if items is not None:
        outcome[door_records.COUNTS_KEY] = {"items": items}
    if items is not None or route in PAGE_OPERATIONS:
        return
    lists = [value for value in structured.values() if isinstance(value, list)]
    if len(lists) == 1 and all(may_name(collection) for collection in noted_facts().collections):
        outcome[door_records.COUNTS_KEY] = {"items": len(lists[0])}


_WORKSPACE_PROVENANCE = "As the workspace answered the operation for the signed-in person; nothing was computed."


async def _hand_over_read(
    result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any], *, provenance: str = _WORKSPACE_PROVENANCE
) -> str:
    structured = result.structured
    operation = str(arguments.get("name") or "").strip()
    if "proposed" in outcome or result.is_error or not structured or not operation:
        return ""
    return await keep_tool_data(
        ToolData(
            tool="workspace",
            operation=operation,
            about=WORKSPACE_ABOUT.get(route_of(operation, arguments.get("input")), operation),
            content=structured,
            provenance=provenance,
        )
    )


def _comparison_card(result: ToolResult, arguments: dict[str, Any], text: str, outcome: dict[str, Any]) -> str:
    number = emit_revision_compare_card(result.structured, arguments.get("input"))
    outcome["compare_card"] = number
    if number is None:
        return text
    return f"{text}\n\nThe person sees both pages side by side, the changes boxed: [[card:{number}]]."


def _presenting(show_card: ShowCard) -> Present:
    async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        text = _show_proposal(result, arguments, result.text, outcome)
        text = show_card(result, arguments, text, outcome)
        _record_read(result, arguments, outcome)
        if not result.is_error:
            note_links(app_links_in(result.structured))
            door_records.replay_evidence(result.records)
        _count_read(result, arguments, outcome)
        handed = await _hand_over_read(result, arguments, outcome)
        return f"{text}\n\n{handed}" if handed else text

    return present


async def _present_outside(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    text = _show_proposal(result, arguments, result.text, outcome)
    connector = answering_connector(result.structured)
    if placed := connector.on_the_row():
        outcome["placed"] = placed
    if service_failed(result.structured):
        outcome["settled"] = "error"
        return text
    asked = asked_connector(str(arguments.get("name") or ""), arguments.get("input"))
    tool = connector.tool or asked.tool
    _record_read(result, arguments, outcome, title=connector.name, connector_id=connector.id, detail=tool)
    if not result.is_error and isinstance(said := (result.structured or {}).get("text"), str):
        note_links(links_in(said))
    if not result.is_error:
        door_records.replay_evidence(result.records)
    handed = await _hand_over_read(result, arguments, outcome, provenance=OUTSIDE_PROVENANCE)
    return f"{text}\n\n{handed}" if handed else text


_NO_PROJECT = (
    "Error: There is no project in this conversation, so there is no task that could belong to a "
    "project. Nothing was created. Do not retry."
)

_OTHER_PROJECT = (
    "Error: A task belongs to the project of this conversation, and the call names another one. "
    "Nothing was created. Do not retry."
)

_NOT_ACCEPTED = "tell the user that the task was not accepted."

_NO_GOAL = "Error: A task needs a description of what is to be done. Nothing was created."

_GOAL_TOO_LONG = (
    f"Error: A goal is at most {TASK_GOAL_MAX_CHARS} characters; this one has {{length}}. Nothing was created. "
    "Shorten it and keep every limit on the work, then call again."
)

_QUEUED = (
    "The task is created and running; it is NOT done. Say in one sentence that you are "
    "taking care of it and will get back — do not claim the result is already available."
)

_SCHEDULED = (
    "The task is created as a recurring schedule; the first run starts at the given "
    "time, not now. Say in one sentence that the schedule is set and when it first "
    "runs — do not claim anything is already done."
)


async def _delegate_prepare(arguments: dict[str, Any]) -> dict[str, Any]:
    project_id = project_context.get_project_id_from_context()
    if not project_id:
        raise PresenterRefusal(_NO_PROJECT)
    given = arguments.get("input") or {}
    params = given.get("params") or {}
    named = str(params.get("id") or "").strip()
    if named and named != project_id:
        raise PresenterRefusal(_OTHER_PROJECT)
    body = given.get("body") or {}
    goal = " ".join(str(body.get("goal") or "").split())
    if not goal:
        raise PresenterRefusal(_NO_GOAL, failure="misfit")
    if len(goal) > TASK_GOAL_MAX_CHARS:
        raise PresenterRefusal(_GOAL_TOO_LONG.format(length=len(goal)), failure="misfit")
    prepared = {**given, "params": {"id": project_id}, "body": {**body, "goal": goal}}
    return {**arguments, "input": prepared}


async def _delegate_present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    body = (arguments.get("input") or {}).get("body") or {}
    goal, kind = str(body.get("goal") or ""), str(body.get("kind") or "")
    if result.is_error or not isinstance(result.structured, dict) or not result.structured.get("taskId"):
        if result.failed_on_server:
            return f"Error creating the task: {result.text} Read the project's tasks before you say it was not created."
        return f"Error creating the task: {result.text}. Nothing was created; " + _NOT_ACCEPTED
    created = result.structured
    outcome["card"] = emit_task_card(created, goal=goal, kind=kind)
    title = str(created.get("title") or goal)
    if created.get("scheduled"):
        next_run = str(created.get("nextRunAt") or "").strip()
        first_run = f" The first run is planned for {next_run}." if next_run else ""
        return f"Schedule created: „{title}“.{first_run} {_SCHEDULED}"
    return f"Task created: „{title}“. {_QUEUED}"


IFC_MEASURE = "ifc-measure"

DXF_MEASURE = "dxf-measure"

DRAWING_MEASURE = "drawing-measure"

DOCUMENT_LOOK = "document-look"


def _note_pages_shown(asked: dict[str, Any], result: ToolResult) -> None:
    [look, *_] = result.records.get(door_records.LOOKS_KEY) or [{}]
    known = (look.get("document") or {}).get("name")
    document = known or asked.get("document") or asked.get("run_file") or "the open document"
    note_looked_at(str(document), asked.get("page") or 1, result.text)


async def _look_present(result: ToolResult, arguments: dict[str, Any], observed: dict[str, Any]) -> str:
    if not result.is_error:
        note_citations(hits_from_door_sources(result.records))
        if result.images:
            _note_pages_shown(input_in_slots(arguments) or {}, result)
    return await door_records.present(result, arguments, observed)


DEFAULT = Presenter(prepare=_as_asked, present=_presenting(show_page))

PRESENTERS: dict[str, Presenter] = {
    memory_notes.MEMORY_NOTE: Presenter(prepare=scoped_notes.prepare_note, present=scoped_notes.present_note),
    memory_notes.FORGET_PERSONAL_NOTE: Presenter(prepare=memory.prepare_forget, present=memory.present_forget),
    REVISION_COMPARE_OPERATION: Presenter(prepare=_as_asked, present=_presenting(_comparison_card)),
    TASK_DELEGATE_OPERATION: Presenter(prepare=_delegate_prepare, present=_delegate_present),
    filing_door.DRAFT_FILE_OPERATION: Presenter(prepare=filing_door.prepare, present=filing_door.present),
    model_query.BIM_MODEL_QUERY: Presenter(prepare=model_query.prepare, present=model_query.present),
    canvas_writes.CREATE: Presenter(prepare=canvas_writes.prepare_create, present=canvas_written.present_create),
    canvas_writes.CREATE_MANY: Presenter(
        prepare=canvas_writes.prepare_create_many, present=canvas_written.present_create_many
    ),
    canvas_writes.UPDATE: Presenter(prepare=canvas_writes.prepare_update, present=canvas_written.present_update),
    canvas_writes.DELETE: Presenter(prepare=canvas_writes.prepare_delete, present=canvas_written.present_delete),
    canvas_writes.REPLY: Presenter(prepare=canvas_writes.prepare_reply, present=canvas_written.present_reply),
    cross_project.CROSS_PROJECT_SEARCH: Presenter(
        prepare=cross_project.prepare_search, present=cross_project.present_lookup
    ),
    cross_project.CROSS_PROJECT_PROJECTS: Presenter(
        prepare=cross_project.prepare_lookup, present=cross_project.present_lookup
    ),
    cross_project.CROSS_PROJECT_BRIEF: Presenter(
        prepare=cross_project.prepare_lookup, present=cross_project.present_lookup
    ),
    CONNECTOR_CALL: Presenter(prepare=_as_asked, present=_present_outside),
    CONNECTOR_TOOL_FIND: Presenter(prepare=_as_asked, present=_present_outside),
    IFC_MEASURE: Presenter(prepare=_as_asked, present=door_records.present, row=ifc_row),
    DXF_MEASURE: Presenter(prepare=_as_asked, present=door_records.present, row=dxf_row),
    search_door.KNOWLEDGE_SEARCH_OPERATION: Presenter(
        prepare=search_door.with_every_excerpt, present=search_door.present, row=search_row
    ),
    files_door.FILES_BROWSE_OPERATION: Presenter(
        prepare=law_door.without_conclusion, present=files_door.present_files, row=files_door.files_row
    ),
    files_door.PASSAGE_READ_OPERATION: Presenter(
        prepare=law_door.without_conclusion, present=files_door.present_passage, row=files_door.passage_row
    ),
    DOCUMENT_LOOK: Presenter(prepare=_as_asked, present=_look_present, row=look_row),
    DRAWING_MEASURE: Presenter(prepare=_as_asked, present=door_records.present, row=drawing_row),
    law_door.LAW_LOOKUP_OPERATION: Presenter(
        prepare=law_door.without_conclusion, present=law_door.present, row=law_door.law_row
    ),
}


def presenter_for(operation: str) -> Presenter:
    return PRESENTERS.get(operation, DEFAULT)


def has_presenter(operation: str) -> bool:
    return operation in PRESENTERS

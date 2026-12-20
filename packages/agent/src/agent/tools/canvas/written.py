from __future__ import annotations

from typing import Any

from agent.common.tool_facts import note_proposed
from agent.tools.workspace.client import ToolResult
from agent.turn.annotation_reply import note_thread_post

from .calls import Refused
from .calls import observe
from .calls import refusal_for
from .cards import excerpt
from .cards import record_canvas_activity
from .client import CanvasRequestError
from .marks import MAX_BODY
from .marks import MEASURE_SHAPES
from .marks import clipped
from .marks import render_not_raised
from .marks import shown_value
from .writes import CREATE
from .writes import CREATE_MANY
from .writes import DELETE
from .writes import REPLY
from .writes import UPDATE
from .writes import Seen
from .writes import seen

SET_ASIDE_EARLIER = "set-aside-earlier"

GATE_DETAIL = "The read gate refused"

_PROPOSED = (
    "These are PROPOSALS: NOTHING has been confirmed YET. They appear in the document as proposals from you "
    "until a person takes over or dismisses each one individually. Do not say the findings were entered or "
    "recorded; say you proposed them and where the person can review them in the document."
)

_STEPS = {CREATE: "mark", CREATE_MANY: "mark", UPDATE: "update", DELETE: "delete", REPLY: "reply"}
_ACTS = {CREATE: "create", CREATE_MANY: "create", UPDATE: "update", DELETE: "delete", REPLY: "reply"}
_CHANGES = (
    ("status", "status", "status", None),
    ("assigneeUserId", "assignee", "assignee", "assigneeName"),
    ("dueOn", "due_on", "due date", None),
    ("kind", "kind", "kind", None),
    ("body", "body", "text", None),
)


def _document(found: Seen | None) -> dict[str, str]:
    return found.document if found is not None else {"id": "", "name": "Dokument"}


def _on(found: Seen | None) -> str:
    name = found.document.get("name") if found is not None else ""
    return f" on „{name}“" if name else " on the document"


def _details(problem: dict[str, Any]) -> dict[str, Any]:
    details = problem.get("details")
    return details if isinstance(details, dict) else {}


def refused_text(result: ToolResult, operation: str) -> str:
    problem = result.problem or {}
    details = _details(problem)
    if str(problem.get("detail") or "").startswith(GATE_DETAIL):
        return result.text
    if details.get("reason") == SET_ASIDE_EARLIER:
        return "Nothing was set." + render_not_raised(details)
    status = problem.get("status") if isinstance(problem.get("status"), int) else None
    reason = details.get("reason") if isinstance(details.get("reason"), str) else None
    error = CanvasRequestError(str(problem.get("detail") or result.text), status=status, reason=reason)
    refused: Refused = refusal_for(error, _ACTS[operation])
    observe(_STEPS[operation], {"step": _STEPS[operation]}, {"refused": refused.code})
    return refused.message


def _box(mark: dict[str, Any]) -> dict[str, Any]:
    points = mark.get("points") if isinstance(mark.get("points"), list) else []
    if mark.get("shape") in MEASURE_SHAPES and points:
        xs, ys = [float(point[0]) for point in points], [float(point[1]) for point in points]
        x0, y0 = min(xs), min(ys)
        return {"shape": "region", "x": x0, "y": y0, "w": max(max(xs) - x0, 0.001), "h": max(max(ys) - y0, 0.001)}
    if mark.get("shape") == "point":
        return {"shape": "point", "x": mark.get("x"), "y": mark.get("y")}
    return {"shape": "region", "x": mark.get("x"), "y": mark.get("y"), "w": mark.get("w"), "h": mark.get("h")}


def set_item(mark: dict[str, Any]) -> dict[str, Any]:
    return {
        "action": "proposed" if mark.get("status") == "proposed" else "created",
        "annotation_id": mark.get("id"),
        "number": mark.get("number"),
        "page": mark.get("page"),
        **_box(mark),
        "kind": mark.get("kind"),
        "body": mark.get("body"),
    }


def render_set(marks: list[dict[str, Any]], found: Seen | None, held: dict[str, Any]) -> str:
    proposed = [mark for mark in marks if mark.get("status") == "proposed"]
    opened = [mark for mark in marks if mark.get("status") != "proposed"]
    parts: list[str] = []
    if proposed:
        where = ", ".join(f"no. {mark.get('number')} on p. {mark.get('page')}" for mark in proposed)
        parts.append(note_proposed(f"Proposed: {len(proposed)} annotation(s){_on(found)} ({where}). {_PROPOSED}"))
    if opened:
        where = ", ".join(f"no. {mark.get('number')} on p. {mark.get('page')}" for mark in opened)
        parts.append(
            f"Set: {len(opened)} annotation(s){_on(found)} ({where}), open, in the name of the person who asked you to."
        )
    return " ".join(parts) + render_not_raised(held)


def _set_observation(marks: list[dict[str, Any]], found: Seen | None) -> dict[str, Any]:
    return {
        "document": _document(found).get("id"),
        "proposed": sum(1 for mark in marks if mark.get("status") == "proposed"),
        "created": sum(1 for mark in marks if mark.get("status") != "proposed"),
        "pages": sorted({mark.get("page") for mark in marks if isinstance(mark.get("page"), int)}),
    }


def _marks_of(result: ToolResult, operation: str) -> list[dict[str, Any]]:
    structured = result.structured or {}
    if operation == CREATE_MANY:
        return [mark for mark in structured.get("annotations") or [] if isinstance(mark, dict)]
    return [structured] if structured.get("id") else []


def _presenting_set(operation: str) -> Any:
    async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        if result.is_error:
            return refused_text(result, operation)
        found = seen()
        marks = _marks_of(result, operation)
        record_canvas_activity(_document(found), [set_item(mark) for mark in marks])
        observed = _set_observation(marks, found)
        outcome.update(observed)
        observe("mark", {"marks": len(marks)}, observed)
        return render_set(marks, found, result.structured or {})

    return present


present_create = _presenting_set(CREATE)
present_create_many = _presenting_set(CREATE_MANY)


def field_changes(before: dict[str, Any], after: dict[str, Any], asked: dict[str, Any]) -> list[dict[str, Any]]:
    changes: list[dict[str, Any]] = []
    for key, field, _, label in _CHANGES:
        if key not in asked and not (key == "assigneeUserId" and "assignee" in asked):
            continue
        change: dict[str, Any] = {"field": field}
        for side, values in (("before", before), ("after", after)):
            change.update(_side_of(side, values, key, label))
        changes.append(change)
    return changes


def _side_of(side: str, values: dict[str, Any], key: str, label: str | None) -> dict[str, str]:
    shown: dict[str, str] = {}
    if values.get(key) is not None:
        shown[side] = str(values[key])
    if label and values.get(label):
        shown[f"{side}_label"] = str(values[label])
    return shown


def _moved(changes: list[dict[str, Any]]) -> str:
    names = {field: name for _, field, name, _ in _CHANGES}
    return "; ".join(
        f"{names[change['field']]} {shown_value(change['field'], change.get('before'), change.get('before_label'))}"
        f" → {shown_value(change['field'], change.get('after'), change.get('after_label'))}"
        for change in changes
    )


async def present_update(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    if result.is_error:
        return refused_text(result, UPDATE)
    found = seen()
    asked = (arguments.get("input") or {}).get("body") or {}
    after = (result.structured or {}).get("annotation") or {}
    before = found.entry if found is not None and found.entry is not None else {}
    number = after.get("number") or before.get("number")
    noted = bool((result.structured or {}).get("noted"))
    changes = field_changes(before, after, asked)
    observed = {"number": number, "fields": sorted(set(asked) - {"note", "expectedStatus"}), "noted": noted}
    outcome.update(observed)
    observe("update", {"fields": observed["fields"]}, observed)
    if not noted:
        return f"Nothing changed: annotation no. {number} was already like that. No note was posted."
    note = str(asked.get("note") or "")
    item = {"action": "changed", "annotation_id": after.get("id"), "number": number, "status": after.get("status")}
    record_canvas_activity(_document(found), [{**item, "changes": changes, "note": excerpt(note)}])
    note_thread_post(str(after.get("id") or ""))
    return (
        f"Changed in the person's name: annotation no. {number}{_on(found)} ({_moved(changes)}). "
        "Your `note` appears as your reply in the thread. Give the number and what you changed in your answer."
    )


def _mark_id(arguments: dict[str, Any]) -> str:
    return str(((arguments.get("input") or {}).get("params") or {}).get("annotationId") or "")


async def present_delete(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    if result.is_error:
        return refused_text(result, DELETE)
    found = seen()
    entry = found.entry if found is not None and found.entry is not None else {}
    number, body = entry.get("number"), entry.get("body")
    record_canvas_activity(_document(found), [{"action": "deleted", "number": number, "body": clipped(body, MAX_BODY)}])
    note_thread_post(_mark_id(arguments))
    outcome.update({"number": number, "deleted": True})
    observe("delete", {"step": "delete"}, {"number": number, "deleted": True})
    return (
        f"Deleted: annotation no. {number}{_on(found)} („{clipped(body, 120)}“) with its thread. This cannot be undone."
    )


async def present_reply(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    if result.is_error:
        return refused_text(result, REPLY)
    found = seen()
    entry = found.entry if found is not None and found.entry is not None else {}
    number = entry.get("number")
    replies = len(entry.get("replies") or []) + 1 if entry else None
    text = str(((arguments.get("input") or {}).get("body") or {}).get("body") or "")
    annotation_id = _mark_id(arguments)
    record_canvas_activity(
        _document(found),
        [{"action": "replied", "annotation_id": annotation_id, "number": number, "excerpt": excerpt(text)}],
    )
    note_thread_post(annotation_id)
    outcome.update({"number": number, "replies": replies})
    observe("reply", {"step": "reply"}, {"number": number, "replies": replies})
    counted = f" ({replies} reply(ies) in the thread)" if replies else ""
    return f"Your reply is now in the thread of annotation no. {number}, marked as your reply{counted}."

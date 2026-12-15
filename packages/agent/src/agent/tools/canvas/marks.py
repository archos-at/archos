from __future__ import annotations

import re
from datetime import date
from typing import Annotated
from typing import Any
from typing import Literal

from pydantic import BaseModel
from pydantic import BeforeValidator
from pydantic import ValidationError

from agent.common.agent_kind import is_agent_kind
from agent.common.turn_file_kinds import turn_states

from .anchored_marks import anchored_payload
from .calls import ANNOTATION_GONE
from .calls import Refused
from .cards import excerpt

MAX_BODY = 2000
MAX_BASIS = 300
MAX_PROPOSALS_PER_CALL = 20
MAX_MEASURE_POINTS = 60
MEASURE_SHAPES = {"line": (2, 2), "path": (2, MAX_MEASURE_POINTS), "polygon": (3, MAX_MEASURE_POINTS)}

_EDGE_SLACK = 0.02


def _normalized(value: object) -> object:
    return value.strip().lower() if isinstance(value, str) else value


Kind = Annotated[Literal["hint", "question", "defect"], BeforeValidator(_normalized)]
Shape = Annotated[Literal["point", "region", "line", "path", "polygon"], BeforeValidator(_normalized)]

Finding = Annotated[Literal["deviation", "undecidable", "met", "not_read"], BeforeValidator(_normalized)]
MAX_FINDING_LINK = 80


class AnnotationProposal(BaseModel):
    page: int | None = None
    shape: Shape = "region"
    x: float = 0
    y: float = 0
    w: float | None = None
    h: float | None = None
    points: list[list[float]] = []
    kind: Kind
    body: str
    basis: str | None = None
    finding: Finding | None = None
    link: str | None = None
    subject: str | None = None
    elements: list[str] = []
    passage: str = ""


MAX_FINDING_SUBJECT = 120

_PROPOSED = (
    "These are PROPOSALS: NOTHING has been confirmed YET. They appear in the document as proposals from you "
    "until a person takes over or dismisses each one individually. Do not say the findings were entered or "
    "recorded; say you proposed them and where the person can review them in the document."
)


_KIND_LABELS = {"hint": "hint", "question": "question", "defect": "defect"}
_STATUS_LABELS = {
    "proposed": "proposal, not yet taken over",
    "open": "open",
    "resolved": "resolved",
    "dismissed": "dismissed",
}
_FINDING_LABELS = {
    "deviation": "finding: deviation",
    "undecidable": "finding: undecidable",
    "met": "finding: met",
    "not_read": "finding: area not read",
}
_LIVE = ("proposed", "open")

MAX_LISTED = 100
MAX_LISTED_BODY = 1000
MAX_LISTED_REPLIES = 10
MAX_LISTED_REPLY = 400


def _text(value: object) -> str:
    return " ".join(str(value).split()) if value is not None else ""


def _clipped(value: object, limit: int) -> str:
    text = _text(value)
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _share(value: object) -> str:
    try:
        return f"{float(value):.2f}"
    except TypeError, ValueError:
        return "?"


def _reading(item: dict[str, Any]) -> str:
    reading = item.get("reading") if isinstance(item.get("reading"), dict) else {}
    unit = "m²" if reading.get("unit") == "m2" else "m"
    try:
        low, value, high = (float(reading[key]) for key in ("low", "value", "high"))
    except KeyError, TypeError, ValueError:
        return ""
    return f", {value:.3f} {unit} (interval {low:.3f} to {high:.3f}, {_text(reading.get('provenance'))})"


def _place(item: dict[str, Any]) -> str:
    if passage := _text(item.get("passage")):
        return f"on the words „{_clipped(passage, MAX_LISTED_REPLY)}“"
    box = item.get("box") if isinstance(item.get("box"), list) and len(item["box"]) == 4 else [None] * 4
    if item.get("shape") in MEASURE_SHAPES:
        count = len(item["points"]) if isinstance(item.get("points"), list) else 0
        return f"{item.get('shape')} through {count} points{_reading(item)}"
    if item.get("shape") == "point":
        return f"point x {_share(box[0])}, y {_share(box[1])}"
    return f"region x {_share(box[0])}–{_share(box[2])}, y {_share(box[1])}–{_share(box[3])}"


def _author(item: dict[str, Any]) -> str:
    name = _text(item.get("createdByName")) or "a person"
    if is_agent_kind(item.get("authorKind")):
        return f"you, for {name}" if item.get("createdByName") else "you"
    return name


def _reply_lines(replies: list[Any]) -> list[str]:
    usable = [reply for reply in replies if isinstance(reply, dict)]
    if not usable:
        return []
    shown = usable[-MAX_LISTED_REPLIES:]
    lines = [f"  Replies ({len(usable)}{', the last ' + str(len(shown)) if len(shown) < len(usable) else ''}):"]
    for reply in shown:
        who = "you" if is_agent_kind(reply.get("authorKind")) else _text(reply.get("createdByName")) or "person"
        lines.append(f"    - {who}: {_clipped(reply.get('body'), MAX_LISTED_REPLY)}")
    return lines


def _annotation_lines(item: dict[str, Any]) -> list[str]:
    kind = _KIND_LABELS.get(str(item.get("kind")), _text(item.get("kind")))
    status = _STATUS_LABELS.get(str(item.get("status")), _text(item.get("status")))
    finding = _FINDING_LABELS.get(str(item.get("finding")))
    what = f"{kind} · {finding}" if finding else kind
    head = f"No. {item.get('number')} · p. {item.get('page')} · {what} · {status} · by {_author(item)}"
    lines = [head, f"  {_clipped(item.get('body'), MAX_LISTED_BODY)}"]
    if basis := _text(item.get("basis")):
        lines.append(f"  {'Evidence' if finding else 'Basis'}: {basis}")
    also = [entry for entry in item.get("alsoIn") or [] if isinstance(entry, dict)]
    if also:
        places = "; ".join(
            f'"{_text(entry.get("documentName"))}" no. {entry.get("number")}, p. {entry.get("page")}' for entry in also
        )
        lines.append(f"  Same finding also in: {places}")
    if assignee := _text(item.get("assigneeName")):
        lines.append(f"  Assignee: {assignee}" + (f", due {_text(item.get('dueOn'))}" if item.get("dueOn") else ""))
    elif item.get("dueOn"):
        lines.append(f"  Due: {_text(item.get('dueOn'))}")
    lines.extend(_reply_lines(item.get("replies") or []))
    on_current = item.get("onCurrentRevision", item.get("onCurrentFassung", True))
    where = _place(item) + ("" if on_current else "; set on an earlier Fassung")
    lines.append(f"  {where} · id {item.get('id')}")
    return lines


def _sort_key(item: dict[str, Any]) -> tuple[int, int, int]:
    live = 0 if item.get("status") in _LIVE else 1
    page = item.get("page") if isinstance(item.get("page"), int) else 0
    number = item.get("number") if isinstance(item.get("number"), int) else 0
    return live, page, number


def _annotations(body: dict[str, Any]) -> list[dict[str, Any]]:
    raw = body.get("annotations") if isinstance(body.get("annotations"), list) else []
    return sorted((item for item in raw if isinstance(item, dict) and item.get("kind") != "change"), key=_sort_key)


def render_list(body: dict[str, Any]) -> str:
    items = _annotations(body)
    named = f"„{body['documentName']}“" if body.get("documentName") else "this document"
    if not items:
        return f"There are no annotations on {named} yet."
    live = sum(1 for item in items if item.get("status") in _LIVE)
    proposed = sum(1 for item in items if item.get("status") == "proposed")
    header = (
        f"Annotations on {named}: {len(items)}, of which {live} open or proposed"
        f" ({proposed} proposals from you that nobody has taken over yet). Locations as shares of the page, "
        "origin top left."
    )
    lines = [header]
    for item in items[:MAX_LISTED]:
        lines.extend(_annotation_lines(item))
    if len(items) > MAX_LISTED:
        lines.append(f"[{len(items) - MAX_LISTED} more, resolved or dismissed, not listed.]")
    return "\n".join(lines)


def _region_size(proposal: AnnotationProposal, index: int) -> tuple[float, float]:
    w, h = proposal.w or 0.0, proposal.h or 0.0
    if w <= 0 or h <= 0:
        raise Refused(f"Error: Proposal {index}: a region needs `w` and `h` greater than 0.")
    x, y = proposal.x, proposal.y
    if x + w > 1 + _EDGE_SLACK or y + h > 1 + _EDGE_SLACK:
        raise Refused(f"Error: Proposal {index}: the region extends beyond the page (x+w and y+h at most 1).")
    return min(w, 1 - x), min(h, 1 - y)


def _measure_points(proposal: AnnotationProposal, index: int) -> list[list[float]]:
    if not turn_states("pdf"):
        raise Refused(f"Error: Proposal {index}: a measurement is kept only on a PDF drawing where you measure.")
    fewest, most = MEASURE_SHAPES[proposal.shape]
    points = proposal.points
    if not fewest <= len(points) <= most:
        raise Refused(f"Error: Proposal {index}: a {proposal.shape} has {fewest} to {most} `points`.")
    if any(len(point) != 2 or not all(0 <= value <= 1 for value in point) for point in points):
        raise Refused(f"Error: Proposal {index}: `points` are shares of the page between 0 and 1, not pixels.")
    return [[round(x, 4), round(y, 4)] for x, y in points]


def _proposal_payload(proposal: AnnotationProposal, index: int) -> dict[str, Any]:
    if (anchored := anchored_payload(proposal, index, max_body=MAX_BODY, max_basis=MAX_BASIS)) is not None:
        return anchored
    if proposal.page is None:
        raise Refused(
            f"Error: Proposal {index}: give `page` (from 1) on a document, `elements` on a building model "
            "or `passage` on a text file."
        )
    if proposal.page < 1:
        raise Refused(f"Error: Proposal {index}: `page` counts from 1.")
    points = _measure_points(proposal, index) if proposal.shape in MEASURE_SHAPES else None
    if points:
        proposal = proposal.model_copy(update={"x": points[0][0], "y": points[0][1], "w": None, "h": None})
    elif proposal.points:
        raise Refused(f"Error: Proposal {index}: a {proposal.shape} has no `points`.")
    if not points and not {"x", "y"} <= proposal.model_fields_set:
        raise Refused(f"Error: Proposal {index}: a {proposal.shape} needs `x` and `y`.")
    if not (0 <= proposal.x <= 1 and 0 <= proposal.y <= 1):
        raise Refused(f"Error: Proposal {index}: `x` and `y` are shares of the page between 0 and 1, not pixels.")
    body = _text(proposal.body)
    if not body or len(body) > MAX_BODY:
        raise Refused(f"Error: Proposal {index}: `body` must have 1 to {MAX_BODY} characters.")
    payload: dict[str, Any] = {
        "page": proposal.page,
        "shape": proposal.shape,
        "x": round(proposal.x, 4),
        "y": round(proposal.y, 4),
        "kind": proposal.kind,
        "body": body,
    }
    if proposal.shape == "region":
        w, h = _region_size(proposal, index)
        payload["w"], payload["h"] = round(w, 4), round(h, 4)
    if points:
        payload["points"] = points
    if basis := _text(proposal.basis):
        payload["basis"] = basis[:MAX_BASIS]
    link = _text(proposal.link)
    if proposal.finding:
        if proposal.shape in MEASURE_SHAPES:
            raise Refused(
                f"Error: Proposal {index}: a `finding` sits on a `point` or a `region`, not on a measurement."
            )
        if proposal.finding == "not_read" and proposal.shape != "region":
            raise Refused(f"Error: Proposal {index}: `not_read` marks an area: use a `region`.")
        payload["finding"] = proposal.finding
        if link:
            payload["link"] = link[:MAX_FINDING_LINK]
        if subject := _subject(proposal, index):
            payload["subject"] = subject
    elif link:
        raise Refused(f"Error: Proposal {index}: `link` joins findings; give the proposal a `finding`.")
    return payload


def _subject(proposal: AnnotationProposal, index: int) -> str | None:
    subject = _text(proposal.subject)
    if subject and len(subject) > MAX_FINDING_SUBJECT:
        raise Refused(f"Error: Proposal {index}: `subject` has at most {MAX_FINDING_SUBJECT} characters.")
    return subject or None


def _coerced(proposals: list[Any]) -> list[AnnotationProposal]:
    try:
        return [
            item if isinstance(item, AnnotationProposal) else AnnotationProposal.model_validate(item)
            for item in proposals
        ]
    except ValidationError as exc:
        raise Refused(f"Error: A proposal is incomplete or invalid ({exc.error_count()} errors).") from exc


def propose_payload(proposals: list[Any]) -> dict[str, Any]:
    if not proposals:
        raise Refused("Error: `mark` needs at least one entry in `proposals`.")
    if len(proposals) > MAX_PROPOSALS_PER_CALL:
        raise Refused(
            f"Error: At most {MAX_PROPOSALS_PER_CALL} proposals per call. Choose the most important or split them up."
        )
    items = _coerced(proposals)
    return {"op": "propose", "proposals": [_proposal_payload(item, index) for index, item in enumerate(items, 1)]}


def _proposed(body: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in body.get("proposed") or [] if isinstance(item, dict)]


def _set_marks(body: dict[str, Any], key: str) -> list[dict[str, Any]]:
    return [item for item in body.get(key) or [] if isinstance(item, dict)]


def _on(body: dict[str, Any]) -> str:
    return f" on „{body['documentName']}“" if body.get("documentName") else " on the document"


_SET_ASIDE_REASONS = {
    "intended": "intended",
    "agreed_with_client": "agreed with the client",
    "not_relevant": "not relevant here",
}


def render_not_raised(body: dict[str, Any]) -> str:
    held = [item for item in body.get("notRaised") or [] if isinstance(item, dict)]
    if not held:
        return ""
    each = "; ".join(
        f"no. {item.get('number')} on p. {item.get('page')}: "
        f"{_SET_ASIDE_REASONS.get(str(item.get('reason')), str(item.get('reason')))}"
        + (f" ({item.get('setAsideByName')})" if item.get("setAsideByName") else "")
        for item in held
    )
    return (
        f" Not raised again: {len(held)} finding(s) a person set aside earlier at the same place ({each}). "
        "Say so in one quiet line; do not propose them again."
    )


def render_proposed(body: dict[str, Any]) -> str:
    proposed = _proposed(body)
    where = ", ".join(f"no. {item.get('number')} on p. {item.get('page')}" for item in proposed)
    return f"Proposed: {len(proposed)} annotation(s){_on(body)} ({where}). {_PROPOSED}{render_not_raised(body)}"


def create_payload(proposals: list[Any]) -> dict[str, Any]:
    return {"op": "create", "marks": propose_payload(proposals)["proposals"]}


def render_created(body: dict[str, Any]) -> str:
    created = _set_marks(body, "created")
    where = ", ".join(f"no. {item.get('number')} on p. {item.get('page')}" for item in created)
    return (
        f"Set: {len(created)} annotation(s){_on(body)} ({where}), open, in the name of the person who asked you to."
        f"{render_not_raised(body)}"
    )


def _box(item: dict[str, Any]) -> dict[str, Any]:
    points = item.get("points") if isinstance(item.get("points"), list) else []
    if item.get("shape") in MEASURE_SHAPES and points:
        xs, ys = [float(point[0]) for point in points], [float(point[1]) for point in points]
        x0, y0 = min(xs), min(ys)
        return {"shape": "region", "x": x0, "y": y0, "w": max(max(xs) - x0, 0.001), "h": max(max(ys) - y0, 0.001)}
    if item.get("shape") == "point":
        return {"shape": "point", "x": item.get("x"), "y": item.get("y")}
    return {"shape": "region", "x": item.get("x"), "y": item.get("y"), "w": item.get("w"), "h": item.get("h")}


def proposed_items(body: dict[str, Any]) -> list[dict[str, Any]]:
    return _set_items(_proposed(body), "proposed")


def created_items(body: dict[str, Any]) -> list[dict[str, Any]]:
    return _set_items(_set_marks(body, "created"), "created")


def _set_items(marks: list[dict[str, Any]], action: str) -> list[dict[str, Any]]:
    return [
        {
            "action": action,
            "annotation_id": item.get("id"),
            "number": item.get("number"),
            "page": item.get("page"),
            **_box(item),
            "kind": item.get("kind"),
            "body": item.get("body"),
        }
        for item in marks
    ]


def replied_item(body: dict[str, Any], text: str) -> dict[str, Any]:
    return {
        "action": "replied",
        "annotation_id": body.get("annotationId"),
        "number": body.get("number"),
        "excerpt": excerpt(text),
    }


def annotation_number(annotation: str) -> int | None:
    ref = (annotation or "").strip().removeprefix("Nr.").strip().lstrip("#")
    return int(ref) if ref.isdigit() else None


def annotation_by_number(body: dict[str, Any], number: int) -> str:
    return annotation_entry(body, number)["id"]


def annotation_entry(body: dict[str, Any], number: int) -> dict[str, Any]:
    match = next((item for item in _annotations(body) if item.get("number") == number), None)
    if match is None or not isinstance(match.get("id"), str):
        raise Refused(ANNOTATION_GONE, "not_found")
    return match


def reply_body(body: str) -> str:
    text = (body or "").strip()
    if not text or len(text) > MAX_BODY:
        raise Refused(f"Error: `reply` needs `body` with 1 to {MAX_BODY} characters.")
    return text


def render_replied(body: dict[str, Any]) -> str:
    return (
        f"Your reply is now in the thread of annotation no. {body.get('number')}, marked as your reply "
        f"({body.get('replies')} reply(ies) in the thread)."
    )


_STATUSES = {
    "open": "open",
    "offen": "open",
    "übernehmen": "open",
    "resolved": "resolved",
    "erledigt": "resolved",
    "dismissed": "dismissed",
    "verworfen": "dismissed",
    "verwerfen": "dismissed",
}
_KINDS = {
    "hint": "hint",
    "hinweis": "hint",
    "question": "question",
    "rückfrage": "question",
    "defect": "defect",
    "mangel": "defect",
}
CLEAR = "-"
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _choice(value: str, allowed: dict[str, str], name: str) -> str:
    key = (value or "").strip().lower()
    if key not in allowed:
        raise Refused(f"Error: `{name}` is one of {', '.join(sorted(set(allowed.values())))}.")
    return allowed[key]


def _due_on(value: str) -> str | None:
    day = value.strip()
    if day == CLEAR:
        return None
    if _DAY.match(day):
        try:
            date.fromisoformat(day)
            return day
        except ValueError:
            pass
    raise Refused(f"Error: `due_on` is a day as YYYY-MM-DD, or `{CLEAR}` to clear it.")


def update_payload(*, status: str, assignee: str, due_on: str, kind: str, body: str, note: str) -> dict[str, Any]:
    text = (note or "").strip()
    if not text or len(text) > MAX_BODY:
        raise Refused(f"Error: `update` needs `note` (1 to {MAX_BODY} characters): what you did and why.")
    payload: dict[str, Any] = {}
    if status.strip():
        payload["status"] = _choice(status, _STATUSES, "status")
    if assignee.strip():
        payload["assignee"] = None if assignee.strip() == CLEAR else assignee.strip()
    if due_on.strip():
        payload["dueOn"] = _due_on(due_on)
    if kind.strip():
        payload["kind"] = _choice(kind, _KINDS, "kind")
    if body.strip():
        payload["body"] = _text(body)[:MAX_BODY]
    if not payload:
        raise Refused("Error: `update` needs at least one change: `status`, `assignee`, `due_on`, `kind` or `body`.")
    return {**payload, "note": text}


_CHANGE_FIELDS = (
    ("status", "status", None),
    ("assigneeUserId", "assignee", "assigneeName"),
    ("dueOn", "due_on", None),
    ("kind", "kind", None),
    ("body", "body", None),
)


def _field_changes(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, Any]]:
    changes: list[dict[str, Any]] = []
    for key, field, label in _CHANGE_FIELDS:
        if key not in before and key not in after:
            continue
        change: dict[str, Any] = {"field": field}
        for side, values in (("before", before), ("after", after)):
            if values.get(key) is not None:
                change[side] = str(values[key])
            if label and values.get(label):
                change[f"{side}_label"] = str(values[label])
        changes.append(change)
    return changes


def changed_item(body: dict[str, Any], note: str) -> dict[str, Any]:
    before = body.get("before") if isinstance(body.get("before"), dict) else {}
    after = body.get("after") if isinstance(body.get("after"), dict) else {}
    return {
        "action": "changed",
        "annotation_id": body.get("annotationId"),
        "number": body.get("number"),
        "status": body.get("status"),
        "changes": _field_changes(before, after),
        "note": excerpt(note),
    }


def _shown(field: str, value: Any, label: Any) -> str:
    if value is None:
        return "–"
    if field == "status":
        return _STATUS_LABELS.get(str(value), str(value))
    if field == "kind":
        return _KIND_LABELS.get(str(value), str(value))
    if field == "body":
        return f"„{_clipped(value, 80)}“"
    return _text(label or value)


_FIELD_NAMES = {"status": "status", "assignee": "assignee", "due_on": "due date", "kind": "kind", "body": "text"}


def render_updated(body: dict[str, Any]) -> str:
    number = body.get("number")
    if not body.get("noted"):
        return f"Nothing changed: annotation no. {number} was already like that. No note was posted."
    moved = "; ".join(
        f"{_FIELD_NAMES[change['field']]} {_shown(change['field'], change.get('before'), change.get('before_label'))}"
        f" → {_shown(change['field'], change.get('after'), change.get('after_label'))}"
        for change in _field_changes(body.get("before") or {}, body.get("after") or {})
    )
    return (
        f"Changed in the person's name: annotation no. {number}{_on(body)} ({moved}). "
        "Your `note` appears as your reply in the thread. Give the number and what you changed in your answer."
    )


def deleted_item(body: dict[str, Any]) -> dict[str, Any]:
    return {"action": "deleted", "number": body.get("number"), "body": _clipped(body.get("body"), MAX_BODY)}


def render_deleted(body: dict[str, Any]) -> str:
    return (
        f"Deleted: annotation no. {body.get('number')}{_on(body)} („{_clipped(body.get('body'), 120)}“) with its "
        "thread. This cannot be undone."
    )


def marks_observation(operation: str, body: dict[str, Any]) -> dict[str, Any]:
    if operation == "list":
        items = _annotations(body)
        by_kind: dict[str, int] = {}
        for item in items:
            by_kind[str(item.get("kind"))] = by_kind.get(str(item.get("kind")), 0) + 1
        live = sum(1 for item in items if item.get("status") in _LIVE)
        return {"document": body.get("documentId"), "annotations": len(items), "live": live, "by_kind": by_kind}
    if operation in ("propose", "create"):
        key = "proposed" if operation == "propose" else "created"
        marks = _set_marks(body, key)
        return {
            "document": body.get("documentId"),
            key: len(marks),
            "pages": sorted({item.get("page") for item in marks if isinstance(item.get("page"), int)}),
        }
    if operation == "update":
        after = body.get("after") if isinstance(body.get("after"), dict) else {}
        return {
            "document": body.get("documentId"),
            "number": body.get("number"),
            "fields": sorted(after),
            "status": body.get("status"),
            "noted": bool(body.get("noted")),
        }
    if operation == "delete":
        return {"document": body.get("documentId"), "number": body.get("number"), "deleted": True}
    return {"document": body.get("documentId"), "number": body.get("number"), "replies": body.get("replies")}

from __future__ import annotations

from typing import Any

from agent.common.agent_kind import is_agent_kind

from .calls import ANNOTATION_GONE
from .calls import Refused

MAX_BODY = 2000
MAX_MEASURE_POINTS = 60
MEASURE_SHAPES = {"line": (2, 2), "path": (2, MAX_MEASURE_POINTS), "polygon": (3, MAX_MEASURE_POINTS)}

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


def clipped(value: object, limit: int) -> str:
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
        return f"on the words „{clipped(passage, MAX_LISTED_REPLY)}“"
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
        lines.append(f"    - {who}: {clipped(reply.get('body'), MAX_LISTED_REPLY)}")
    return lines


def _annotation_lines(item: dict[str, Any]) -> list[str]:
    kind = _KIND_LABELS.get(str(item.get("kind")), _text(item.get("kind")))
    status = _STATUS_LABELS.get(str(item.get("status")), _text(item.get("status")))
    finding = _FINDING_LABELS.get(str(item.get("finding")))
    what = f"{kind} · {finding}" if finding else kind
    head = f"No. {item.get('number')} · p. {item.get('page')} · {what} · {status} · by {_author(item)}"
    lines = [head, f"  {clipped(item.get('body'), MAX_LISTED_BODY)}"]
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


def _not_listed(rest: list[dict[str, Any]]) -> str:
    live = sum(1 for item in rest if item.get("status") in _LIVE)
    if not live:
        return f"[{len(rest)} more, resolved or dismissed, not listed.]"
    return f"[{len(rest)} more not listed, {live} of them still open or proposed.]"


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
        lines.append(_not_listed(items[MAX_LISTED:]))
    return "\n".join(lines)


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


def annotation_number(annotation: str) -> int | None:
    ref = (annotation or "").strip().removeprefix("Nr.").strip().lstrip("#")
    return int(ref) if ref.isdigit() else None


def annotation_entry(body: dict[str, Any], number: int) -> dict[str, Any]:
    match = next((item for item in _annotations(body) if item.get("number") == number), None)
    if match is None or not isinstance(match.get("id"), str):
        raise Refused(ANNOTATION_GONE, "not_found")
    return match


def shown_value(field: str, value: Any, label: Any) -> str:
    if value is None:
        return "–"
    if field == "status":
        return _STATUS_LABELS.get(str(value), str(value))
    if field == "kind":
        return _KIND_LABELS.get(str(value), str(value))
    if field == "body":
        return f"„{clipped(value, 80)}“"
    return _text(label or value)


def marks_observation(body: dict[str, Any]) -> dict[str, Any]:
    items = _annotations(body)
    by_kind: dict[str, int] = {}
    for item in items:
        by_kind[str(item.get("kind"))] = by_kind.get(str(item.get("kind")), 0) + 1
    live = sum(1 for item in items if item.get("status") in _LIVE)
    return {"document": body.get("documentId"), "annotations": len(items), "live": live, "by_kind": by_kind}

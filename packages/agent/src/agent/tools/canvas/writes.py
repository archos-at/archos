from __future__ import annotations

import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any
from typing import NoReturn

from agent.common.turn_file_kinds import turn_states

from .calls import Refused
from .calls import call
from .calls import document_of
from .calls import envelope
from .marks import MEASURE_SHAPES
from .marks import annotation_entry
from .marks import annotation_number
from .target import Unresolved
from .target import is_uuid
from .target import resolve_target

CREATE = "annotation-create"
CREATE_MANY = "annotation-batch-create"
UPDATE = "annotation-update"
DELETE = "annotation-delete"
REPLY = "annotation-reply-create"

IFC_GLOBAL_ID = re.compile(r"^[0-9A-Za-z_$]{22}$")
MAX_MARKED_ELEMENTS = 500
MAX_PASSAGE = 2000
CLEAR = "-"
_EDGE_SLACK = 0.02
_PLACE = frozenset({"page", "shape", "x", "y", "w", "h", "points"})

DOCUMENT_PARAM = (
    "The file name from the overview, or the document id. Omit it for the document open on the canvas, otherwise "
    "this chat's document."
)
ANNOTATION_PARAM = "The annotation's id, or its number from `canvas__marks`."
ELEMENTS = (
    "On a building model, instead of `page` and a place: the GlobalIds of the elements the mark sits on, as "
    "`ops__bim_model_query` or `ifc_measure` gave them this turn. No `finding` there."
)
MARK_GUIDE = (
    "The mark's text in the office's German, concrete and short. A mark stays a proposal until a person takes it "
    "over or dismisses it: never say a defect has been entered. `proposed` false only when the person asks for "
    "exactly this mark; your own findings always stay proposals. Estimate the spot with `look` first. A "
    "measurement on a PDF drawing is a `line`, `path` or `polygon` with ordered `points`. The same finding on "
    "several documents: one call per document, one shared `link`. The file is called Dokument or Fassung, never Plan."
)
NOTE_GUIDE = (
    "Required: one sentence on what you did, e.g. „Erledigt: Lichte Breite im Schnitt B-B mit 1,25 m kotiert.“; it "
    "appears as your reply in the thread. Change a mark only when the person asks for this change to this mark; "
    "if the office lets you only propose, the person changes it themselves. A request to check whether something "
    "is fixed asks for no change: answer it with `ops__annotation_reply_create`, and the person resolves it."
)
REPLY_GUIDE = (
    "Your reply in the mark's thread; everyone who opens the document reads it at once: short, understandable on "
    "its own, without source marks like [1]. Asked to check whether marks of an earlier revision are fixed in the "
    "current one: one reply per mark, beginning with „In <Fassung> behoben:“ or „Weiterhin offen:“ and saying "
    "what you see at the spot; look first with `look`. You do not change the status in doing so."
)
MARK_FIELDS = frozenset(
    {
        "page",
        "shape",
        "x",
        "y",
        "w",
        "h",
        "points",
        "kind",
        "body",
        "basis",
        "finding",
        "subject",
        "proposed",
        "link",
        "passage",
    }
)
UPDATE_FIELDS = frozenset({"status", "assignee", "dueOn", "kind", "body", "note"})
REPLY_FIELDS = frozenset({"body"})

NEEDS_ANNOTATION = "Error: give `annotationId`: the id or the number from `canvas__marks`."
NEEDS_NOTE = "Error: an update needs `note`: one sentence on what you did and why; it becomes your reply in the thread."
NEEDS_CHANGE = "Error: an update needs at least one change: `status`, `assignee`, `dueOn`, `kind` or `body`."
NEEDS_MARKS = "Error: give at least one mark in `annotations`."


@dataclass(frozen=True)
class Seen:
    document: dict[str, str]
    entry: dict[str, Any] | None = None


_SEEN: ContextVar[Seen | None] = ContextVar("canvas_write_seen", default=None)


def seen() -> Seen | None:
    return _SEEN.get()


def _refuse(message: str) -> NoReturn:
    from agent.tools.workspace.presenters import PresenterRefusal

    raise PresenterRefusal(message)


def _dict(value: object) -> dict[str, Any]:
    return dict(value) if isinstance(value, dict) else {}


def _required(schema: dict[str, Any], required: list[str]) -> dict[str, Any]:
    shaped = dict(schema)
    if required:
        shaped["required"] = required
    else:
        shaped.pop("required", None)
    return shaped


def _with_params(schema: dict[str, Any], *, on_mark: bool) -> dict[str, Any]:
    properties = _dict(schema.get("properties"))
    params = _dict(properties.get("params"))
    fields = {**_dict(params.get("properties")), "id": {"type": "string", "description": DOCUMENT_PARAM}}
    if on_mark:
        fields["annotationId"] = {"type": "string", "description": ANNOTATION_PARAM}
    properties["params"] = _required({**params, "properties": fields}, ["annotationId"] if on_mark else [])
    required = [key for key in schema.get("required") or [] if key != "params" or on_mark]
    return _required({**schema, "properties": properties}, required)


def _with_body(schema: dict[str, Any], shape: Any) -> dict[str, Any]:
    properties = _dict(schema.get("properties"))
    properties["body"] = shape(_dict(properties.get("body")))
    return {**schema, "properties": properties}


def _guided(fields: dict[str, Any], name: str, guide: str) -> dict[str, Any]:
    return {**fields, name: {**_dict(fields.get(name)), "description": guide}}


def _mark_fields(body: dict[str, Any]) -> dict[str, Any]:
    fields = {key: value for key, value in _dict(body.get("properties")).items() if key in MARK_FIELDS}
    fields = _guided(fields, "body", MARK_GUIDE)
    fields["elements"] = {"type": "array", "items": {"type": "string"}, "description": ELEMENTS}
    return _required({**body, "properties": fields}, ["body"])


def _kept(names: frozenset[str], guide: tuple[str, str]) -> Any:
    def shape(body: dict[str, Any]) -> dict[str, Any]:
        fields = {key: value for key, value in _dict(body.get("properties")).items() if key in names}
        return _required({**body, "properties": _guided(fields, *guide)}, [guide[0]])

    return shape


def create_schema(schema: dict[str, Any]) -> dict[str, Any]:
    return _with_body(_with_params(schema, on_mark=False), _mark_fields)


def update_schema(schema: dict[str, Any]) -> dict[str, Any]:
    return _with_body(_with_params(schema, on_mark=True), _kept(UPDATE_FIELDS, ("note", NOTE_GUIDE)))


def reply_schema(schema: dict[str, Any]) -> dict[str, Any]:
    return _with_body(_with_params(schema, on_mark=True), _kept(REPLY_FIELDS, ("body", REPLY_GUIDE)))


def delete_schema(schema: dict[str, Any]) -> dict[str, Any]:
    return _with_params(schema, on_mark=True)


def _elements(value: object, label: str) -> list[str]:
    raw = value if isinstance(value, list) else []
    elements = list(dict.fromkeys(" ".join(str(item).split()) for item in raw if str(item).strip()))
    if len(elements) > MAX_MARKED_ELEMENTS:
        _refuse(f"Error: {label}at most {MAX_MARKED_ELEMENTS} `elements`.")
    invented = [element for element in elements if not IFC_GLOBAL_ID.match(element)]
    if invented:
        _refuse(
            f"Error: {label}{', '.join(invented[:3])} is no IFC GlobalId. "
            "Take the 22-character GlobalIds from the model."
        )
    return elements


def _on_model(mark: dict[str, Any], elements: list[str], label: str) -> dict[str, Any]:
    if mark.get("finding") or mark.get("link"):
        _refuse(f"Error: {label}a `finding` sits on a page, not on a model's elements.")
    selection = {"selection": elements, "defaultVisibility": True, "exceptions": [], "coloring": []}
    kept = {key: value for key, value in mark.items() if key not in _PLACE}
    return {**kept, "page": 1, "shape": "point", "x": 0.5, "y": 0.5, "viewpoint": {"components": selection}}


def _passage(value: object, label: str) -> dict[str, Any] | None:
    quoted = _dict(value) if isinstance(value, dict) else {"exact": value} if isinstance(value, str) else {}
    exact = " ".join(str(quoted.get("exact") or "").split())
    if len(exact) > MAX_PASSAGE:
        _refuse(f"Error: {label}quote at most {MAX_PASSAGE} characters as the `passage`.")
    return {**quoted, "exact": exact} if exact else None


def _on_text(mark: dict[str, Any], passage: dict[str, Any], label: str) -> dict[str, Any]:
    if mark.get("finding") or mark.get("link"):
        _refuse(f"Error: {label}a `finding` sits on a page, not on a text's words.")
    kept = {key: value for key, value in mark.items() if key not in _PLACE}
    return {**kept, "page": 1, "shape": "point", "x": 0.5, "y": 0.5, "passage": passage}


def _number(value: object) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def _region(mark: dict[str, Any], label: str) -> dict[str, Any]:
    x, y, w, h = (_number(mark.get(key)) for key in ("x", "y", "w", "h"))
    if x is None or y is None or w is None or h is None or w <= 0 or h <= 0:
        return mark
    if x + w > 1 + _EDGE_SLACK or y + h > 1 + _EDGE_SLACK:
        _refuse(f"Error: {label}the region extends beyond the page (x+w and y+h at most 1).")
    return {**mark, "w": round(min(w, 1 - x), 4), "h": round(min(h, 1 - y), 4)}


def mark_body(body: dict[str, Any], label: str = "") -> dict[str, Any]:
    mark = {key: value for key, value in body.items() if key not in {"elements", "passage"}}
    elements = _elements(body.get("elements"), label)
    passage = _passage(body.get("passage"), label)
    if elements and passage:
        _refuse(f"Error: {label}a mark sits on `elements` of a model or on a `passage`, not on both.")
    if elements:
        return _on_model(mark, elements, label)
    if passage:
        return _on_text(mark, passage, label)
    shape = str(mark.get("shape") or "region").strip().lower()
    mark["shape"] = shape
    if shape in MEASURE_SHAPES and not turn_states("pdf"):
        _refuse(f"Error: {label}a measurement is kept only on a PDF drawing where you measure.")
    return _region(mark, label) if shape == "region" else mark


async def _resolved(given: dict[str, Any]) -> tuple[dict[str, Any], dict[str, str]]:
    named = str(_dict(given.get("params")).get("id") or "")
    try:
        signed = envelope()
        target = await resolve_target(named, signed)
        if isinstance(target, Unresolved):
            _refuse(target.message)
        listing = await call({"op": "list"}, target, signed)
    except Refused as refused:
        _refuse(refused.message)
    return listing, document_of(listing, target)


def _annotation(given: dict[str, Any], listing: dict[str, Any]) -> dict[str, Any]:
    ref = str(_dict(given.get("params")).get("annotationId") or "").strip()
    if is_uuid(ref):
        listed = [item for item in listing.get("annotations") or [] if isinstance(item, dict)]
        return next((item for item in listed if str(item.get("id")).lower() == ref.lower()), {"id": ref})
    number = annotation_number(ref)
    if number is None:
        _refuse(NEEDS_ANNOTATION)
    try:
        return annotation_entry(listing, number)
    except Refused as refused:
        _refuse(refused.message)


def _prepared(
    arguments: dict[str, Any], given: dict[str, Any], params: dict[str, str], body: dict[str, Any] | None
) -> dict[str, Any]:
    prepared = {**given, "params": params}
    if body is not None:
        prepared["body"] = body
    return {**arguments, "input": prepared}


async def prepare_create(arguments: dict[str, Any]) -> dict[str, Any]:
    given = _dict(arguments.get("input"))
    body = mark_body(_dict(given.get("body")))
    listing, document = await _resolved(given)
    _SEEN.set(Seen(document))
    return _prepared(arguments, given, {"id": document["id"]}, body)


async def prepare_create_many(arguments: dict[str, Any]) -> dict[str, Any]:
    given = _dict(arguments.get("input"))
    body = _dict(given.get("body"))
    marks = [item for item in body.get("annotations") or [] if isinstance(item, dict)]
    if not marks:
        _refuse(NEEDS_MARKS)
    shaped = [mark_body(mark, f"Mark {index}: ") for index, mark in enumerate(marks, 1)]
    listing, document = await _resolved(given)
    _SEEN.set(Seen(document))
    return _prepared(arguments, given, {"id": document["id"]}, {**body, "annotations": shaped})


def _change(body: dict[str, Any]) -> dict[str, Any]:
    if not str(body.get("note") or "").strip():
        _refuse(NEEDS_NOTE)
    change = {key: None if value == CLEAR else value for key, value in body.items()}
    if not set(change) - {"note"}:
        _refuse(NEEDS_CHANGE)
    return change


async def _on_mark(arguments: dict[str, Any], body: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any]]:
    given = _dict(arguments.get("input"))
    listing, document = await _resolved(given)
    entry = _annotation(given, listing)
    _SEEN.set(Seen(document, entry if "number" in entry else None))
    params = {"id": document["id"], "annotationId": str(entry["id"])}
    return _prepared(arguments, given, params, body), entry


async def prepare_update(arguments: dict[str, Any]) -> dict[str, Any]:
    change = _change(_dict(_dict(arguments.get("input")).get("body")))
    prepared, entry = await _on_mark(arguments, change)
    status = entry.get("status")
    if isinstance(status, str):
        prepared["input"]["body"] = {**change, "expectedStatus": status}
    return prepared


async def prepare_delete(arguments: dict[str, Any]) -> dict[str, Any]:
    prepared, _ = await _on_mark(arguments, None)
    prepared["input"].pop("body", None)
    return prepared


async def prepare_reply(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _dict(_dict(arguments.get("input")).get("body"))
    prepared, _ = await _on_mark(arguments, body)
    return prepared

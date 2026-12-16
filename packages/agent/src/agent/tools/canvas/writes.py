from __future__ import annotations

import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any
from typing import NoReturn

from agent.common.steering import hold_for_steer
from agent.common.turn_file_kinds import turn_states

from .calls import Refused
from .calls import document_of
from .calls import envelope
from .calls import list_marks
from .marks import MEASURE_SHAPES
from .marks import annotation_entry
from .marks import annotation_number
from .target import DEFAULT_DOCUMENT
from .target import Unresolved
from .target import is_uuid
from .target import resolve_target

CREATE = "annotation-create"
CREATE_MANY = "annotation-batch-create"
UPDATE = "annotation-update"
DELETE = "annotation-delete"
REPLY = "annotation-reply-create"

hold_for_steer(CREATE, CREATE_MANY, UPDATE, DELETE, REPLY)

IFC_GLOBAL_ID = re.compile(r"^[0-9A-Za-z_$]{22}$")
MAX_MARKED_ELEMENTS = 500
MAX_PASSAGE = 2000
CLEAR = "-"
_EDGE_SLACK = 0.02
_PLACE = frozenset({"page", "shape", "x", "y", "w", "h", "points"})

CREATE_DESCRIPTION = (
    "Places one annotation (Anmerkung) on a document and returns its number: a lasting mark a person acts on "
    "(defect, question, hint, or a check's result). It applies at once, seen by everyone in the document, and "
    "unless `proposed` is false stays a proposal until a person takes it over or dismisses it: say it is "
    "proposed, not entered. Read annotation_list first so nothing is marked twice. To point the asker at a "
    "place, write `:place[A]{page= x= y=}` in the answer; presence points for colleagues while you answer; "
    "many marks on one document go through call_operation `issue-import` `from: list`. On a page: `page`, "
    "`shape` (default region), `x`, `y`, and `w`, `h` for a region, estimated with look, as shares of the "
    "page from the top left; a measurement on a PDF drawing is a `line`, `path` or `polygon` on the ordered "
    "`points` drawing_measure answered. In a text file give `passage`, on a building model `elements`, "
    "instead of a place. It lands on the current Fassung; `kind` defaults to defect. A check's result sets "
    "`finding` with its evidence in `basis`; the same finding on several documents takes one call each with "
    "one shared `link`. `finding` and `link` sit only on a page."
)
DOCUMENT_PARAM = f"File name from the inventory, or document id; {DEFAULT_DOCUMENT}."
ELEMENTS = (
    "The GlobalIds of the building model's elements the mark sits on, as bim-model-query or ifc-measure gave them "
    "this turn."
)
FIELD_GUIDES = {
    "body": (
        "The mark's text in the office's German, short and concrete; the file is a Dokument or Fassung, never a Plan."
    ),
    "proposed": (
        "Unset or true: a proposal. false: entered open in the asker's name, only when they asked for exactly this "
        "mark; your own findings stay proposals. An office may allow only proposals."
    ),
    "link": "One short label the same finding shares on several documents of this conversation.",
    "finding": "A check's verdict here; not_read only on a region you could not read.",
    "basis": "The evidence for the mark or its `finding`: the value and the rule it rests on.",
}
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
NEEDS_ANNOTATION = "Error: give `annotationId`: the id or the number from `annotation_list`."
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


def _with_params(schema: dict[str, Any]) -> dict[str, Any]:
    properties = _dict(schema.get("properties"))
    params = _dict(properties.get("params"))
    fields = {**_dict(params.get("properties")), "id": {"type": "string", "description": DOCUMENT_PARAM}}
    properties["params"] = _required({**params, "properties": fields}, [])
    required = [key for key in schema.get("required") or [] if key != "params"]
    return _required({**schema, "properties": properties}, required)


def _with_body(schema: dict[str, Any], shape: Any) -> dict[str, Any]:
    properties = _dict(schema.get("properties"))
    properties["body"] = shape(_dict(properties.get("body")))
    return {**schema, "properties": properties}


def _guided(fields: dict[str, Any], name: str, guide: str) -> dict[str, Any]:
    return {**fields, name: {**_dict(fields.get(name)), "description": guide}}


def _plain(part: Any) -> Any:
    if isinstance(part, list):
        return [_plain(item) for item in part]
    if not isinstance(part, dict):
        return part
    shaped = {key: _plain(value) for key, value in part.items() if key != "default"}
    branches = [branch for branch in shaped.get("anyOf") or [] if branch != {"type": "null"}]
    if "anyOf" in shaped and len(branches) == 1:
        shaped = {**branches[0], **{key: value for key, value in shaped.items() if key != "anyOf"}}
    tuple_items = shaped.get("prefixItems")
    if isinstance(tuple_items, list) and tuple_items and all(item == tuple_items[0] for item in tuple_items):
        shaped = {**{key: value for key, value in shaped.items() if key != "prefixItems"}, "items": tuple_items[0]}
    return shaped


def _mark_fields(body: dict[str, Any]) -> dict[str, Any]:
    fields = {key: _plain(value) for key, value in _dict(body.get("properties")).items() if key in MARK_FIELDS}
    for name, guide in FIELD_GUIDES.items():
        fields = _guided(fields, name, guide)
    fields["elements"] = {"type": "array", "items": {"type": "string"}, "description": ELEMENTS}
    return _required({**body, "properties": fields}, ["body"])


def create_schema(schema: dict[str, Any]) -> dict[str, Any]:
    return _with_body(_with_params(schema), _mark_fields)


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
        listing = await list_marks(target)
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

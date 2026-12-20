from __future__ import annotations

import logging
from typing import Any

from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from nat.plugin_api import Builder
from nat.plugin_api import FunctionGroup
from nat.plugin_api import FunctionGroupBaseConfig
from nat.plugin_api import register_function_group

from ..look.cards import note_reference
from .calls import Refused
from .calls import call
from .calls import document_of
from .calls import envelope
from .calls import list_marks
from .calls import observe
from .marks import marks_observation
from .marks import render_list
from .policy import shared_write_refusal
from .presence import note_presence
from .room import highlight_payload
from .room import point_payload
from .room import render_room
from .room import room_observation
from .target import DEFAULT_DOCUMENT
from .target import Target
from .target import Unresolved
from .target import resolve_target

logger = logging.getLogger(__name__)

GROUP = "canvas"

_DOCUMENT = f"`document`: file name or id; {DEFAULT_DOCUMENT}."

DESCRIPTIONS = {
    "presence": (
        "Who has this document open now: page, viewport, selected annotation, frame being drawn; use it when „hier“ "
        "or „das“ is not settled by the focus region. `page`, `x`, `y` move your pointer there (optional `label`, at "
        "most 80 characters); `w`, `h` and a `label` add a frame, placed after `look`. Both show to colleagues in the "
        "document until your answer ends; for the asker write `:place[A]{page= x= y=}` in the answer, and a "
        "lasting mark is `annotation-create` through call_operation. "
        "Coordinates: shares of the page as shown, 0 to 1, from the top left. "
        f"{_DOCUMENT}"
    ),
    "annotation_list": (
        "Lists a document's annotations (Anmerkungen): number, page and place, kind, status, text, basis, "
        "assignee, due date, replies; open and proposed first, beyond 100 only a count. Read it before a protocol "
        "and before `annotation-create`, so nothing is marked twice, and before acting on one with call_operation "
        "(`params.annotationId`: number or id; `params.id`: the document, or leave it out). These apply at once, "
        "so make only the change asked for: `issue-comment-change` `act: add` answers in its thread (`body.body` "
        "short, readable alone, no source marks; asked whether an earlier Fassung's marks are fixed, one reply per "
        "mark starting „In <Fassung> behoben:“ or „Weiterhin offen:“, status unchanged); `issue-change` "
        "`act: update` changes status, assignee, due date, kind or text, `body.note` one sentence posted as your "
        "reply; `issue-change` `act: delete` removes a mark the person set or took over; a proposal of yours is "
        f"dismissed with `issue-change` `act: update` status `dismissed`. {_DOCUMENT}"
    ),
}


declare(
    ToolDeclaration(
        name="canvas",
        nat_type="document_canvas",
        chat=True,
        evidence=NotASource(
            "the review canvas: reads marks, points and shows; a mark is a person's note, never a passage "
            "a reader cites"
        ),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset({Needs.PERSON}),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "returns Anmerkungen and room presence the BFF admitted for the turn; no page content of a collection",
        ),
        members=(
            Member(
                name="presence", status=None, step="presence", writes_project_state=True, scripts=Scripts.IN_THE_RUN
            ),
            Member(
                name="annotation_list",
                status="status.action.annotationsRead",
                step="annotations",
                writes_project_state=False,
                scripts=Scripts.IN_THE_RUN,
            ),
        ),
    )
)


class DocumentCanvasConfig(FunctionGroupBaseConfig, name="document_canvas"): ...


async def _target(document: str) -> tuple[Target, Any]:
    signed = envelope()
    target = await resolve_target(document, signed)
    if isinstance(target, Unresolved):
        raise Refused(target.message, "unresolved_document")
    return target, signed


def _shared_write_allowed(step: str) -> None:
    if (refusal := shared_write_refusal()) is not None:
        observe(step, {"step": step}, {"refused": "restricted"})
        raise Refused(refusal, "restricted")


async def _refusing(step: str, run: Any) -> Any:
    try:
        return await run()
    except Refused as refused:
        if refused.code != "restricted":
            observe(step, {"step": step}, {"refused": refused.code})
        return refused.message


NEEDS_PLACE = "Error: a pointer needs `page`, `x` and `y`; leave all three out to read who is in the document."
NEEDS_FRAME = "Error: a frame needs both `w` and `h`; leave both out to move only your pointer."


async def run_room(
    document: str = "",
    page: int | None = None,
    x: float | None = None,
    y: float | None = None,
    w: float | None = None,
    h: float | None = None,
    label: str = "",
) -> str:
    if page is None and x is None and y is None and w is None and h is None:
        return await _read_room(document)
    if page is None or x is None or y is None:
        observe("room", {"step": "room"}, {"refused": "invalid_arguments"})
        return NEEDS_PLACE
    if w is None and h is None:
        return await run_point(page, x, y, label, document)
    if w is None or h is None:
        observe("room", {"step": "room"}, {"refused": "invalid_arguments"})
        return NEEDS_FRAME
    return await run_highlight(page, x, y, w, h, label, document)


async def _read_room(document: str) -> str:

    async def body() -> str:
        target, signed = await _target(document)
        result = await call({"op": "room"}, target, signed)
        observe("room", {"step": "room"}, room_observation(result))
        return render_room(result)

    return await _refusing("room", body)


async def run_point(page: int, x: float, y: float, label: str = "", document: str = "") -> str:

    async def body() -> str:
        payload = point_payload(page, x, y, label)
        if "label" in payload:
            _shared_write_allowed("point")
        target, signed = await _target(document)
        result = await call(payload, target, signed)
        note_presence(target.document_id)
        note_reference(
            document_of(result, target),
            payload["page"],
            point=[payload["x"], payload["y"]],
            label=payload.get("label", ""),
        )
        observe("point", {"page": payload["page"], "label": "label" in payload}, {"ok": True})
        return (
            f"Your pointer is on p. {payload['page']}, visible to everyone in the document "
            f"until your answer is finished."
        )

    return await _refusing("point", body)


async def run_highlight(page: int, x: float, y: float, w: float, h: float, label: str, document: str = "") -> str:

    async def body() -> str:
        payload = highlight_payload(page, x, y, w, h, label)
        _shared_write_allowed("highlight")
        target, signed = await _target(document)
        result = await call(payload, target, signed)
        note_presence(target.document_id)
        box = [payload["x"], payload["y"], payload["w"], payload["h"]]
        note_reference(document_of(result, target), payload["page"], region=box, label=payload["label"])
        observe("highlight", {"page": payload["page"]}, {"ok": True})
        return (
            f"The frame „{payload['label']}“ on p. {payload['page']} is visible to everyone in the document until your "
            "answer is finished."
        )

    return await _refusing("highlight", body)


async def run_marks(document: str = "") -> str:

    async def body() -> str:
        target, signed = await _target(document)
        result = await list_marks(target)
        observe("marks", {"step": "marks"}, marks_observation(result))
        return render_list(result)

    return await _refusing("marks", body)


@register_function_group(config_type=DocumentCanvasConfig)
async def document_canvas(config: DocumentCanvasConfig, _builder: Builder):
    group = FunctionGroup(config=config)
    for name, fn in (
        ("presence", run_room),
        ("annotation_list", run_marks),
    ):
        group.add_function(name, fn, description=DESCRIPTIONS[name])
    yield group

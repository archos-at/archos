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
from .target import Target
from .target import Unresolved
from .target import resolve_target

logger = logging.getLogger(__name__)

GROUP = "canvas"

_DOCUMENT = (
    "`document` (optional): the file name from the overview, or the id; without it, the document open on the canvas, "
    "otherwise this chat's document."
)
_FRAME = "Locations are a share of the page as displayed: 0 to 1, origin top left, no pixels."

DESCRIPTIONS = {
    "room": (
        "The document's live room. Without `page`: who has it open right now, each person's page and viewport, "
        "which annotation they selected, which frame they are drawing, and how many annotations are open; use it "
        "when „hier“, „das“ or „diese Stelle“ is not already settled by the focus region. With `page`, `x`, `y`: "
        "moves your pointer there for everyone in the document, with an optional short `label` (at most 80 "
        "characters). With `w`, `h` and a `label` as well, e.g. „Hier: Fluchtweg 1,10 m“: shows the others that "
        "frame; look first with `look`. Pointer and frame disappear when your answer is finished; a spot you show "
        "the person who asked, „zeig mir die Stelle“ too, goes in the answer as `:place`, which stays on the plan. "
        f"{_FRAME} {_DOCUMENT}"
    ),
    "marks": (
        "Reads a document's annotations with number, page, kind, status, text, basis, assignee, "
        "due date and replies. Read before a protocol and before `ops__annotation_create`, so nothing is marked "
        "twice, and before you act on one through `workspace__call` (`params.annotationId`: its id or number, "
        "`params.id`: the `document`, or leave it out): `annotation-reply-create` answers in its thread "
        "(`body.body` short, readable on its own, no source marks; asked whether marks of an earlier Fassung are "
        "fixed, one reply per mark beginning „In <Fassung> behoben:“ or „Weiterhin offen:“, the status unchanged); "
        "`annotation-update` makes only the change the person asked for, its `body.note` one sentence on what you "
        f"did, posted as your reply; `annotation-delete`. {_DOCUMENT}"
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
            Member(name="room", status=None, step="annotations", writes_project_state=True, scripts=Scripts.IN_THE_RUN),
            Member(
                name="marks",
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
        ("room", run_room),
        ("marks", run_marks),
    ):
        group.add_function(name, fn, description=DESCRIPTIONS[name])
    yield group

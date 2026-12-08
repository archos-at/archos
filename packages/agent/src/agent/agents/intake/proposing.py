from __future__ import annotations

from typing import Any

from langchain_core.tools import StructuredTool

from . import client
from .recording import NotSent
from .recording import checked_quote
from .recording import screened_values
from .session import IntakeSession
from .tool_inputs import HeldValue
from .tool_inputs import ProposeBuildingInput

PROPOSE_BUILDING_TOOL = "propose_building"

PROPOSE_BUILDING_DESCRIPTION = (
    "Propose a building the documents describe as one of several separate buildings of this project (Haus A and "
    "Haus B, a Turm and a Hofhaus, Bauteil 1 and 2), when the profile does not list it as a Bauwerk yet. Give its "
    "name as the document writes it, the verbatim quote that names it with where it stands, and the values the "
    "documents state for THIS building, keyed as intake_needs lists a Bauwerk's needs but without @bldgN "
    "(escape_level_m, storeys_above_ground, dwelling_units@residential), each with its own quote, checked as "
    "record_values checks them. A proposal is not a building: a person confirms or dismisses each one in the "
    "setup, and only on confirmation do its values become suggestions on that building. Propose each building "
    "once; to add values found later, call again with the same name. Never propose a single building the "
    "documents describe alone (its values go on @bldg1 with record_values), a Geschoß, a Nutzungseinheit, a "
    "neighbouring building or an existing building that is not part of the works. Outcomes: proposed; merged "
    "(the name was proposed already); refused, with the reason: dismissed (a person said no; do not propose it "
    "again), exists (the project has this building; the answer names its @bldgN for record_values), too-many, "
    "unreadable-file. Each value is held or refused with its reason."
)

_PROPOSAL_TEXT = {
    "proposed": "proposed — a person confirms or dismisses it in the setup; it is no building until then",
    "merged": "already proposed in this name; the values below were added to that proposal",
}
_PROPOSAL_REFUSAL_TEXT = {
    "dismissed": "refused: a person dismissed this building before; do not propose it again",
    "exists": (
        "refused: the project already has this building ({building}); record its values with record_values on "
        "keys ending @{building}"
    ),
    "too-many": "refused: the project holds as many buildings and proposals as it can",
    "unreadable-file": "refused: this file may not feed the profile; name the building from another document",
}
_VALUE_TEXT = {
    "held": "held with the proposal; it becomes a suggestion on the building once a person confirms it",
    "vocabulary": "refused: not a value this question takes",
    "unknown-key": "refused: no question asked per Bauwerk writes this key",
    "dismissed": "refused: the building was dismissed",
    "unreadable-file": "refused: this file may not feed the profile",
    "too-many": "refused: the proposal holds as many values as it can",
}


def _result_lines(body: dict[str, Any], sent: list[Any], session: IntakeSession, lines: dict[int, str]) -> str:
    outcome = str(body.get("outcome") or "")
    reason = str(body.get("reason") or "")
    building = str(body.get("buildingId") or "")
    if outcome == "refused":
        session.refusals[f"propose:{reason or 'unknown'}"] += 1
        head = _PROPOSAL_REFUSAL_TEXT.get(reason, f"refused ({reason or 'no reason given'})").format(building=building)
    else:
        session.outcomes[f"building_{outcome}"] += 1
        head = _PROPOSAL_TEXT.get(outcome, outcome or "no outcome")
    results = body.get("values") if isinstance(body.get("values"), list) else []
    for position, candidate in enumerate(sent):
        result = results[position] if position < len(results) and isinstance(results[position], dict) else None
        if result is None:
            lines[candidate.index] = f"- {candidate.key}: not held — the proposal was refused"
            continue
        said = str(result.get("reason") or result.get("outcome") or "")
        lines[candidate.index] = f"- {candidate.key} = {candidate.value!r}: {_VALUE_TEXT.get(said, said)}"
    return head


async def propose_building(session: IntakeSession, item: ProposeBuildingInput) -> str:
    if session.stale:
        return "Not sent: this reading is no longer the project's current one. Call finish_intake and stop."
    if session.finished:
        return "Not sent: the intake is already finished."
    name = " ".join((item.name or "").split())
    if not name:
        return "Not sent: a building needs its name as the document writes it."
    place = checked_quote(item)
    if isinstance(place, NotSent):
        return f"Not sent: the quote naming the building — {place.text.removeprefix('not sent: ')}"
    batch = list(item.values or [])[: client.MAX_RECORD_VALUES]
    lines: dict[int, str] = {}
    to_send = await screened_values(session, list(batch), session.building_need, lines)
    evidence = {"fileName": place.file_name, "page": place.page, "quote": place.quote}
    reply = await client.call_intake(
        "propose", client.propose_request(session.job_id, name, evidence, [c.wire() for c in to_send])
    )
    session.stale = session.stale or reply.stale
    if not reply.ok:
        return reply.refusal
    head = _result_lines(reply.body, to_send, session, lines)
    out = [f"{name}: {head}", *(lines[index] for index in sorted(lines))]
    if len(item.values or []) > len(batch):
        out.append(f"[{len(item.values) - len(batch)} more value(s) not sent: at most {client.MAX_RECORD_VALUES}.]")
    return "\n".join(out)


def make_propose_tool(session: IntakeSession) -> StructuredTool:
    async def _propose(
        name: str,
        quote: str,
        citation: str | None = None,
        file_name: str | None = None,
        page: int | None = None,
        values: list[HeldValue] | None = None,
    ) -> str:
        item = ProposeBuildingInput(
            name=name, quote=quote, citation=citation, file_name=file_name, page=page, values=values or []
        )
        return await propose_building(session, item)

    return StructuredTool.from_function(
        coroutine=_propose,
        name=PROPOSE_BUILDING_TOOL,
        description=PROPOSE_BUILDING_DESCRIPTION,
        args_schema=ProposeBuildingInput,
    )

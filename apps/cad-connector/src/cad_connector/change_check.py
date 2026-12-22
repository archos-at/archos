import logging
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from cad_connector.change_plan import Plan, answered_items, read_values
from cad_connector.change_rows import AnnouncedRow, element_row
from cad_connector.element_details import exists, leaves_of, read_details, row_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.element_reads import as_elements
from cad_connector.instances import Instance
from cad_connector.shown_fields import ShownFields, kinds_of
from cad_connector.wire import CHANGE_ROWS, CallFailed, ChangeRow

log = logging.getLogger(__name__)
HOSTED = {"Wall": ("Door", "Window"), "Roof": ("Skylight",), "Shell": ("Skylight",)}
HOSTS_FLAG = {"Door": "hasDoor", "Window": "hasWindow"}
HIERARCHIES = ("Railing", "CurtainWall", "Stair", "Beam", "Column")
STAIR_PARTS = ("Riser", "Tread")
CAPTURE, CHANGES, RELEASE = (
    "elements_capture_element_state",
    "elements_get_element_changes_since",
    "elements_release_element_state",
)


@dataclass(frozen=True)
class Baseline:
    """The model right before the change: the elements it can reach, and a mark to list new and deleted ones from."""

    watched: dict[str, ElementDraft]
    state_id: dict | None


@dataclass
class Measured:
    rows: list[ChangeRow]
    verified: int = 0
    also_changed: list[ChangeRow] = field(default_factory=list)


async def take_baseline(instance: Instance, plan: Plan) -> Baseline:
    others = await read_details(instance, [guid for guid in plan.elements if guid not in plan.drafts])
    watched = dict(plan.drafts) | _drafts(others)
    hosted = await _hosted(instance, watched)
    watched |= _drafts(await read_details(instance, [guid for guid in hosted if guid not in watched]))
    try:
        state_id = (await instance.archicad.call(CAPTURE, {}))["stateId"]
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        state_id = None
    return Baseline(watched, state_id)


def _drafts(details: dict[str, dict]) -> dict[str, ElementDraft]:
    return {guid: ElementDraft.of(guid, one) for guid, one in details.items() if exists(one)}


async def _hosted(instance: Instance, watched: dict[str, ElementDraft]) -> list[str]:
    found: list[str] = []
    for host, kinds in HOSTED.items():
        for kind in kinds:
            flag = HOSTS_FLAG.get(kind, "")
            hosts = [guid for guid, one in watched.items() if one.kind == host and one.before.get(flag) is not False]
            if hosts:
                asked = {"elements": as_elements(hosts), "connectedElementType": kind}
                found.extend(await _connected(instance, asked))
    return found


async def _connected(instance: Instance, asked: dict) -> list[str]:
    try:
        answer = await instance.archicad.call("elements_get_connected_elements", asked)
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        return []
    lists = [one.get("elements", []) for one in answer.get("connectedElements", [])]
    return [one["elementId"]["guid"].upper() for some in lists for one in some]


async def measure(
    instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow], results: Sequence[dict], baseline: Baseline
) -> Measured:
    """Reads the model again: which announced rows came true, and what changed besides."""
    guids = _created_guids(plan, rows, results)
    try:
        return await _measured(instance, plan, rows, guids, baseline)
    except Exception as error:
        log.warning("The change ran, but it could not be read back: %s", type(error).__name__)
        return Measured([_named(one.row, guids.get(at)) for at, one in enumerate(rows)])


def _created_guids(plan: Plan, rows: Sequence[AnnouncedRow], results: Sequence[dict]) -> dict[int, str]:
    left = {
        at: [
            item.get("elementId", {}).get("guid")
            for _, item in answered_items({"elements": response.get("elements", [])})
        ]
        for at, response in enumerate(results[: len(plan.steps)])
        if plan.steps[at].action == "create"
    }
    found: dict[int, str] = {}
    for at, one in enumerate(rows):
        if one.creation and left.get(one.creation.step) and (guid := left[one.creation.step].pop(0)):
            found[at] = guid.upper()
    return found


async def _measured(
    instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow], guids: dict[int, str], baseline: Baseline
) -> Measured:
    values = await read_values(instance, [(one.guid, one.prop) for one in plan.changing])
    new, deleted = await _new_and_deleted(instance, baseline)
    new = [guid for guid in new if guid not in baseline.watched]
    now = await read_details(instance, [*baseline.watched, *guids.values(), *new])
    unclaimed = [guid for guid in new if guid not in guids.values() and _is_whole(now.get(guid))]
    _claim_copies(rows, guids, unclaimed, now)
    measured = Measured([])
    for at, one in enumerate(rows):
        guid = guids.get(at)
        measured.verified += _came_true(one, plan, now, values, guid)
        measured.rows.append(_measured_row(one, guid, now))
    gone = [guid for guid in baseline.watched if not exists(now.get(guid))]
    told = {one.row.guid for one in rows if one.row.action == "delete"}
    lost = [guid for guid in dict.fromkeys([*deleted, *gone]) if guid not in told]
    measured.also_changed = [
        *(element_row(row_of(guid, now[guid]), guid, "create") for guid in unclaimed),
        *(_lost_row(guid, baseline) for guid in lost),
        *await _surprises(instance, plan, baseline, now),
    ][:CHANGE_ROWS]
    return measured


async def forget(instance: Instance, baseline: Baseline) -> None:
    if baseline.state_id is None:
        return
    try:
        await instance.archicad.call(RELEASE, {"stateId": baseline.state_id})
    except CallFailed as error:
        log.info("A mark of the model was not released: %s", error.code)


async def _new_and_deleted(instance: Instance, baseline: Baseline) -> tuple[list[str], list[str]]:
    if baseline.state_id is None:
        return [], []
    asked = {"stateId": baseline.state_id}
    changes = await instance.archicad.call(CHANGES, asked)
    await instance.archicad.call(RELEASE, asked)
    new, deleted = (
        [one["elementId"]["guid"].upper() for one in changes[name]] for name in ("newElements", "deletedElements")
    )
    return new, deleted


def _is_whole(detail: dict | None) -> bool:
    """Not a part, such as the segment of a beam, which comes and goes with the element it belongs to."""
    if not exists(detail):
        return False
    kind = detail["type"]
    return kind not in STAIR_PARTS and not any(kind != one and kind.startswith(one) for one in HIERARCHIES)


def _claim_copies(
    rows: Sequence[AnnouncedRow], guids: dict[int, str], unclaimed: list[str], now: dict[str, dict]
) -> None:
    for at, one in enumerate(rows):
        if at in guids or one.creation is None or one.creation.original is None:
            continue
        copy = next((guid for guid in unclaimed if now[guid]["type"] == one.creation.type), None)
        if copy:
            unclaimed.remove(copy)
            guids[at] = copy


def _came_true(
    one: AnnouncedRow, plan: Plan, now: dict[str, dict], values: dict[tuple[str, str], Any], created: str | None
) -> bool:
    if one.setting:
        found = values.get((one.setting.guid, one.setting.prop.key))
        return one.setting.prop.same(found, one.setting.after)
    if one.change:
        return plan.drafts[one.change.guid].took(one.change.path, leaves_of(now.get(one.change.guid)))
    if one.creation:
        return exists(now.get(created)) and one.creation.took(leaves_of(now[created]))
    return one.row.action == "delete" and not exists(now.get(one.row.guid))


def _measured_row(one: AnnouncedRow, guid: str | None, now: dict[str, dict]) -> ChangeRow:
    if one.creation is None or not exists(now.get(guid)):
        return _named(one.row, guid)
    found = row_of(guid, now[guid])
    return element_row(found, guid, "create", after=one.row.after)


def _named(row: ChangeRow, guid: str | None) -> ChangeRow:
    return row.model_copy(update={"guid": guid}) if guid else row


def _lost_row(guid: str, baseline: Baseline) -> ChangeRow:
    known = baseline.watched.get(guid)
    row = None if known is None else row_of(guid, {"type": known.kind, **known.before})
    return element_row(row, guid, "delete")


async def _surprises(instance: Instance, plan: Plan, baseline: Baseline, now: dict[str, dict]) -> list[ChangeRow]:
    announced: dict[str, list[tuple[Any, Any]]] = {}
    for one in plan.changing:
        announced.setdefault(one.guid, []).append((one.before, one.after))
    found = [
        change
        for guid, draft in baseline.watched.items()
        if exists(now.get(guid))
        for change in draft.surprises(leaves_of(now[guid]), tuple(announced.get(guid, ())))
    ]
    shown = await ShownFields.reading(instance, kinds_of(found))
    return [shown.row(one, row_of(one.guid, now[one.guid])) for one in found]

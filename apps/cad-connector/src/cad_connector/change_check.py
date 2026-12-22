import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from cad_connector.change_plan import Plan, answered_items
from cad_connector.change_rows import AnnouncedRow, element_row
from cad_connector.element_details import attributes_in, exists, leaves_of, read_details, row_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.element_reads import as_elements
from cad_connector.instances import Instance
from cad_connector.property_states import PropertyState, read_states
from cad_connector.shown_fields import ShownFields, kinds_of
from cad_connector.wall_sections import section_of
from cad_connector.wire import CHANGE_ROWS, CallFailed, ChangeRow, NotConfirmed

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
    not_confirmed: list[NotConfirmed] = field(default_factory=list)
    confirmed_elements: int = 0
    also_changed: list[ChangeRow] = field(default_factory=list)

    @property
    def verified(self) -> int:
        return len(self.rows) - len(self.not_confirmed)


def elements_in(rows: Sequence[AnnouncedRow]) -> dict[str | int, list[int]]:
    found: dict[str | int, list[int]] = {}
    for at, one in enumerate(rows):
        found.setdefault(one.row.guid or at, []).append(at)
    return found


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
        named = [_named(one.row, guids.get(at)) for at, one in enumerate(rows)]
        return Measured(named, [_not_confirmed(one, None) for one in named])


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
    states = await read_states(instance, [(one.guid, one.prop) for one in plan.changing])
    new, deleted = await _new_and_deleted(instance, baseline)
    new = [guid for guid in new if guid not in baseline.watched]
    now = await read_details(instance, [*baseline.watched, *guids.values(), *new])
    unclaimed = [guid for guid in new if guid not in guids.values() and _is_whole(now.get(guid))]
    _claim_copies(rows, guids, unclaimed, now)
    measured = Measured([])
    measured.rows = [_measured_row(one, guids.get(at), now, states) for at, one in enumerate(rows)]
    failed = {at for at, one in enumerate(rows) if not _came_true(one, plan, now, states, guids.get(at))}
    found = await _found_instead(instance, plan, {at: rows[at] for at in failed}, now, states, guids)
    measured.not_confirmed = [_not_confirmed(measured.rows[at], found.get(at)) for at in sorted(failed)]
    measured.confirmed_elements = sum(not failed & set(places) for places in elements_in(rows).values())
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
    one: AnnouncedRow,
    plan: Plan,
    now: dict[str, dict],
    states: dict[tuple[str, str], PropertyState],
    created: str | None,
) -> bool:
    if one.setting:
        return one.setting.came_true(states.get((one.setting.guid, one.setting.prop.key)))
    if one.change:
        return plan.drafts[one.change.guid].took(one.change.path, leaves_of(now.get(one.change.guid)))
    if one.creation:
        return exists(now.get(created)) and one.creation.took(leaves_of(now[created]))
    return one.row.action == "delete" and not exists(now.get(one.row.guid))


async def _found_instead(
    instance: Instance,
    plan: Plan,
    failed: dict[int, AnnouncedRow],
    now: dict[str, dict],
    states: dict[tuple[str, str], PropertyState],
    created: Mapping[int, str],
) -> dict[int, Any]:
    fields = {
        at: replace(
            one.change, after=plan.drafts[one.change.guid].found(one.change.path, leaves_of(now.get(one.change.guid)))
        )
        for at, one in failed.items()
        if one.change
    }
    different = {
        at: one.creation.differing(leaves_of(now[created[at]]))
        for at, one in failed.items()
        if one.creation and exists(now.get(created.get(at)))
    }
    kinds = {kind for one in different.values() for kind, _, _ in attributes_in(one)}
    shown = await ShownFields.reading(instance, kinds_of(fields.values()) | kinds)
    settings = {at: states.get((one.setting.guid, one.setting.prop.key)) for at, one in failed.items() if one.setting}
    values = {at: state.value for at, state in settings.items() if state}
    made = {
        at: {shown.name(name): shown.value(name, value) for name, value in one.items()}
        for at, one in different.items()
        if one
    }
    return {at: shown.value(one.path, one.after) for at, one in fields.items()} | values | made


def _not_confirmed(row: ChangeRow, found: Any) -> NotConfirmed:
    return NotConfirmed(**{name: getattr(row, name) for name in ChangeRow.model_fields}, found=found)


def _measured_row(
    one: AnnouncedRow, guid: str | None, now: dict[str, dict], states: dict[tuple[str, str], PropertyState]
) -> ChangeRow:
    if one.setting and one.setting.use_default:
        state = states.get((one.setting.guid, one.setting.prop.key))
        return one.row.model_copy(update={"after": state.value if state else None})
    if one.row.section:
        section = {**one.row.section, "after": section_of(leaves_of(now.get(one.row.guid)))}
        return one.row.model_copy(update={"section": section})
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

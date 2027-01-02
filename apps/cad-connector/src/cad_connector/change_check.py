import logging
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from cad_connector.archicad_port import canonical
from cad_connector.change_plan import Plan, PlannedStep
from cad_connector.change_rows import AnnouncedRow, Place, element_row, elements_in, still_open
from cad_connector.change_stages import Ran, Tried
from cad_connector.created_elements import Creation
from cad_connector.element_details import attributes_in, exists, leaves_of, read_details, row_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.element_reads import everything_listed
from cad_connector.hosted_openings import hosted_openings
from cad_connector.instances import Instance
from cad_connector.property_states import PropertyState, read_states
from cad_connector.shown_fields import ShownFields, kinds_of
from cad_connector.standing_settings import COUNTERPARTS, StandingSettings, standing_settings
from cad_connector.take_back import Looks, looks_of
from cad_connector.values_after import Computed, Shown, ValuesAfter, says_the_same
from cad_connector.wall_sections import section_of
from cad_connector.wire import CHANGE_ROWS, CallFailed, ChangeRow, ElementRow, Missed, NotConfirmed

log = logging.getLogger(__name__)
HIERARCHIES = ("Railing", "CurtainWall", "Stair", "Beam", "Column")
STAIR_PARTS = ("Riser", "Tread")
MARKER = "Object"
DUCT_OR_NAMELESS_PIECE = "Unknown"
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
    looks: Looks = field(default_factory=dict)
    listed: Mapping[str, ElementRow] = field(default_factory=dict)


@dataclass
class Measured:
    rows: list[ChangeRow]
    not_confirmed: list[NotConfirmed] = field(default_factory=list)
    confirmed_elements: int = 0
    also_changed: list[ChangeRow] = field(default_factory=list)

    missed: list[Missed] = field(default_factory=list)
    answered: int = 0
    looks: Looks = field(default_factory=dict)

    @property
    def unverified(self) -> int:
        return len(self.not_confirmed) + len(self.missed)

    @property
    def verified(self) -> int:
        return len(self.rows) - self.unverified


@dataclass(frozen=True)
class Changes:
    new: list[str]
    modified: list[str]
    deleted: list[str]


@dataclass(frozen=True)
class Now:
    details: dict[str, dict]
    states: dict[tuple[str, str], PropertyState]
    attributes: frozenset[str]
    still_open: Mapping[Place, Mapping[str | None, Any]]
    shown: Mapping[tuple[str, str], Shown] = field(default_factory=dict)
    standing: StandingSettings = field(default_factory=StandingSettings)

    def leaves(self, guid: str | None) -> dict[str, Any]:
        return leaves_of(self.details.get(guid))


async def take_baseline(instance: Instance, plan: Plan) -> Baseline:
    others = await read_details(instance, [guid for guid in plan.elements if guid not in plan.drafts])
    watched = dict(plan.drafts) | _drafts(others)
    hosted = await hosted_openings(instance, watched)
    openings = await read_details(instance, [one for some in hosted.values() for one in some if one not in watched])
    watched |= _drafts(openings)
    states = {(one.guid, one.prop.key): one.state for one in plan.changing}
    looks = looks_of({guid: (plan.details | others | openings)[guid] for guid in watched}, states)
    try:
        state_id = (await instance.archicad.call(CAPTURE, {}))["stateId"]
    except CallFailed as error:
        if error.code not in ("archicad", "refused"):
            raise
        state_id = None
    return Baseline(watched, state_id, looks, await everything_listed(instance) if plan.run else {})


def _drafts(details: dict[str, dict]) -> dict[str, ElementDraft]:
    return {guid: ElementDraft.of(guid, one) for guid, one in details.items() if exists(one)}


async def measure(
    instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow], tried: Tried, ran: Ran, baseline: Baseline
) -> Measured:
    guids = _created_guids(rows, ran)
    try:
        return await _measured(instance, plan, rows, tried, ran, guids, baseline)
    except Exception as error:
        log.warning("The change ran, but it could not be read back: %s", type(error).__name__)
        named = [_named(one.row, guids.get(at)) for at, one in enumerate(rows)]
        told = {at: _why_not(ran, one) if _is_untouched(ran, one) else None for at, one in enumerate(rows)}
        return Measured(
            named,
            [_not_confirmed(named[at], None) for at, why in told.items() if why is None],
            missed=_all_missed(plan, named, rows, told),
        )


def _created_guids(rows: Sequence[AnnouncedRow], ran: Ran) -> dict[int, str]:
    made = {at: _made_by(ran, one.creation) for at, one in enumerate(rows) if one.creation}
    return {at: guids[0] for at, guids in made.items() if guids}


def _made_by(ran: Ran, creation: Creation) -> list[str]:
    lists = (one for one in ran.answers.get(creation.step, {}).values() if isinstance(one, list))
    items = next(lists, [])
    return list(_elements_in(items[creation.item])) if creation.item < len(items) else []


def _elements_in(answered: Any) -> Iterator[str]:
    if isinstance(answered, dict):
        if isinstance(answered.get("elementId"), dict) and "guid" in answered["elementId"]:
            yield answered["elementId"]["guid"].upper()
        answered = list(answered.values())
    for one in answered if isinstance(answered, list) else ():
        yield from _elements_in(one)


async def _measured(
    instance: Instance,
    plan: Plan,
    rows: Sequence[AnnouncedRow],
    tried: Tried,
    ran: Ran,
    guids: dict[int, str],
    baseline: Baseline,
) -> Measured:
    states = await read_states(instance, [(one.guid, one.prop) for one in plan.changing])
    changes = await changes_since(instance, baseline)
    new = [guid for guid in changes.new if guid not in baseline.watched]
    besides = [guid for guid in changes.modified if ran.alone and guid not in baseline.watched]
    details = await read_details(instance, [*baseline.watched, *guids.values(), *new, *besides])
    there = await _attributes_there(instance, plan)
    shown = await ValuesAfter(tuple(one.computed.read for one in rows if one.computed)).now(instance)
    standing = await standing_settings(instance, [one for one in plan.steps if _was_compared(one, rows)])
    now = Now(details, states, there, await still_open(instance, plan, tried), shown, standing)
    besides = _changed_without_pieces(plan, _really_changed(instance, besides, details), details)
    besides = [guid for guid in besides if guid not in _hosts_of(new, details)]
    unclaimed = [guid for guid in new if guid not in guids.values() and _is_whole(details.get(guid))]
    _claim_copies(rows, guids, unclaimed, details)
    measured = Measured([_measured_row(one, guids.get(at), now) for at, one in enumerate(rows)])
    whole = [guid for guid in new if _is_whole(details.get(guid))]
    measured.looks = looks_of(
        {guid: details.get(guid) for guid in [*baseline.watched, *guids.values(), *whole]}, states
    )
    failed = _judge(measured, plan, rows, ran, guids, now)
    otherwise = {at: rows[at] for at, why in failed.items() if why is None}
    found = await _found_instead(instance, plan, otherwise, now, guids)
    measured.not_confirmed = [_not_confirmed(measured.rows[at], found.get(at)) for at in otherwise]
    measured.confirmed_elements = sum(not failed.keys() & set(places) for places in elements_in(rows).values())
    gone = [guid for guid in baseline.watched if not exists(details.get(guid))]
    told = {one.row.guid for one in rows if one.row.action == "delete"}
    lost = [guid for guid in dict.fromkeys([*_without_parts(changes.deleted, baseline), *gone]) if guid not in told]
    surprises = await _surprises(instance, plan, rows, baseline, details)
    named = [guid for guid in unclaimed if details[guid]["type"] != DUCT_OR_NAMELESS_PIECE]
    made = [element_row(row_of(guid, details[guid]), guid, "create") for guid in named]
    facts = _tell_in_detail(measured, rows, failed, [*(made if ran.alone else ()), *surprises])
    measured.also_changed = [
        *(one for one in (*made, *surprises) if one not in facts),
        *(_lost_row(guid, baseline) for guid in lost),
        *(element_row(row_of(one, details[one]), one, "modify") for one in besides),
    ][:CHANGE_ROWS]
    return measured


def _judge(
    measured: Measured, plan: Plan, rows: Sequence[AnnouncedRow], ran: Ran, guids: Mapping[int, str], now: Now
) -> dict[int, str | None]:
    failed: dict[int, str | None] = {}
    for at, one in enumerate(rows):
        came_true = _came_true(one, plan, now, guids.get(at))
        why_not = _why_not(ran, one)
        if came_true is None and why_not is None:
            measured.answered += 1
        elif not came_true:
            failed[at] = why_not
    measured.missed = _all_missed(plan, measured.rows, rows, failed)
    return failed


def _was_compared(step: PlannedStep, rows: Sequence[AnnouncedRow]) -> bool:
    return step.title in COUNTERPARTS and any(one.standing and one.standing.step == step.number for one in rows)


def _why_not(ran: Ran, row: AnnouncedRow) -> str | None:
    return next(filter(None, (ran.why_not(*place) for place in row.places)), None)


def _is_untouched(ran: Ran, row: AnnouncedRow) -> bool:
    return bool(row.places) and all(ran.why_not(*place) for place in row.places)


def _all_missed(
    plan: Plan, told: Sequence[ChangeRow], rows: Sequence[AnnouncedRow], failed: Mapping[int, str | None]
) -> list[Missed]:
    notes = {step.number: step.note for step in plan.run}
    return [_missed(told[at], why, notes, rows[at].places) for at, why in failed.items() if why]


def _tell_in_detail(
    measured: Measured, rows: Sequence[AnnouncedRow], failed: Mapping[int, Any], found: Sequence[ChangeRow]
) -> list[ChangeRow]:
    open_places: dict[str, list[int]] = {}
    for at, one in enumerate(rows):
        if one.row.guid and one.certain != "wholly" and at not in failed:
            open_places.setdefault(one.row.guid, []).append(at)
    facts = [one for one in found if one.action == "create" or one.guid in open_places]
    vague = {places[0] for places in open_places.values() if len(places) == 1 and rows[places[0]].certain == "not"}
    told = {at for at in vague if rows[at].row.guid in {one.guid for one in facts}}
    measured.answered -= len(told)
    measured.rows = [one for at, one in enumerate(measured.rows) if at not in told] + facts
    return facts


def _missed(row: ChangeRow, why: str, notes: Mapping[int, str | None], places: Sequence[Place]) -> Missed:
    note = next((notes.get(step) for step, _ in places), None)
    return Missed(guid=row.guid, field=row.field, message=why, note=note)


async def _attributes_there(instance: Instance, plan: Plan) -> frozenset[str]:
    kinds = {one.kind for one in plan.made}
    lists = [await instance.attributes(one, renewed=True) for one in kinds]
    return frozenset(one.guid for some in lists for one in some.attributes)


async def forget(instance: Instance, baseline: Baseline) -> None:
    if baseline.state_id is None:
        return
    try:
        await instance.archicad.call(RELEASE, {"stateId": baseline.state_id})
    except CallFailed as error:
        log.info("A mark of the model was not released: %s", error.code)


async def changes_since(instance: Instance, baseline: Baseline) -> Changes:
    if baseline.state_id is None:
        return Changes([], [], [])
    asked = {"stateId": baseline.state_id}
    changes = await instance.archicad.call(CHANGES, asked)
    await instance.archicad.call(RELEASE, asked)
    lists = (changes[name] for name in ("newElements", "modifiedElements", "deletedElements"))
    return Changes(*([one["elementId"]["guid"].upper() for one in some] for some in lists))


async def left_something(instance: Instance, baseline: Baseline) -> bool:
    found = await changes_since(instance, baseline)
    details = await read_details(instance, found.modified)
    return bool(found.new or found.deleted or _really_changed(instance, found.modified, details))


def _really_changed(instance: Instance, guids: Sequence[str], details: dict[str, dict]) -> list[str]:
    return [guid for guid in guids if canonical(details.get(guid)) != instance.restless.get(guid)]


def _changed_without_pieces(plan: Plan, guids: Sequence[str], details: Mapping[str, dict]) -> list[str]:
    whole = [guid for guid in guids if _is_whole(details.get(guid))]
    if all(draft.kind != DUCT_OR_NAMELESS_PIECE for draft in plan.drafts.values()):
        return whole
    return [guid for guid in whole if details[guid]["type"] != DUCT_OR_NAMELESS_PIECE]


def _hosts_of(guids: Iterable[str], details: Mapping[str, dict]) -> set[str]:
    owners = ((details.get(guid) or {}).get("details", {}).get("ownerElementId", {}) for guid in guids)
    return {one["guid"].upper() for one in owners if "guid" in one}


def _is_whole(detail: dict | None) -> bool:
    """Not a part, such as the segment of a beam or a door's marker, which comes and goes with what it belongs to."""
    if not exists(detail):
        return False
    kind = detail["type"]
    if kind == MARKER and (detail.get("details") or {}).get("ownerElementId"):
        return False
    return not _is_part(kind)


def _is_part(kind: str) -> bool:
    return kind in STAIR_PARTS or any(kind != one and kind.startswith(one) for one in HIERARCHIES)


def _without_parts(gone: Sequence[str], baseline: Baseline) -> list[str]:
    return [guid for guid in gone if guid in baseline.listed and not _is_part(baseline.listed[guid].type)]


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


def _came_true(one: AnnouncedRow, plan: Plan, now: Now, created: str | None) -> bool | None:
    """Whether the model shows it. None where only the answer of Archicad can say so."""
    if one.setting:
        return one.setting.came_true(now.states.get((one.setting.guid, one.setting.prop.key)))
    if one.change:
        draft, leaves = plan.drafts[one.change.guid], now.leaves(one.change.guid)
        if draft.took(one.change.path, leaves):
            return True
        return False if draft.is_shown(one.change.path, leaves) else None
    if one.creation:
        return (exists(now.details.get(created)) and one.creation.took(now.leaves(created))) if created else None
    if one.made:
        return one.made.guid in now.attributes
    if one.computed:
        return one.computed.came_true(now.shown.get((one.computed.read.guid, one.computed.read.prop.key)))
    if one.standing:
        return now.standing.took(one.standing)
    if one.certain == "partly" and one.places[0] in now.still_open:
        return one.row.field not in now.still_open[one.places[0]]
    if one.certain != "wholly":
        return None
    return one.row.action == "delete" and not exists(now.details.get(one.row.guid))


async def _found_instead(
    instance: Instance, plan: Plan, failed: Mapping[int, AnnouncedRow], now: Now, created: Mapping[int, str]
) -> dict[int, Any]:
    fields = {
        at: replace(one.change, after=plan.drafts[one.change.guid].found(one.change.path, now.leaves(one.change.guid)))
        for at, one in failed.items()
        if one.change
    }
    different = {
        at: one.creation.differing(now.leaves(created[at]))
        for at, one in failed.items()
        if one.creation and exists(now.details.get(created.get(at)))
    }
    kinds = {kind for one in different.values() for kind, _, _ in attributes_in(one)}
    shown = await ShownFields.reading(instance, kinds_of(fields.values()) | kinds)
    settings = {
        at: now.states.get((one.setting.guid, one.setting.prop.key)) for at, one in failed.items() if one.setting
    }
    values = {at: state.value for at, state in settings.items() if state}
    made = {
        at: {shown.name(name): shown.value(name, value) for name, value in one.items()}
        for at, one in different.items()
        if one
    }
    dry = {at: now.still_open[one.places[0]][one.row.field] for at, one in failed.items() if one.certain == "partly"}
    standing = {at: now.standing.instead_of(one.standing) for at, one in failed.items() if one.standing}
    return {at: shown.value(one.path, one.after) for at, one in fields.items()} | values | made | dry | standing


def _not_confirmed(row: ChangeRow, found: Any) -> NotConfirmed:
    return NotConfirmed(**{name: getattr(row, name) for name in ChangeRow.model_fields}, found=found)


def _measured_row(one: AnnouncedRow, guid: str | None, now: Now) -> ChangeRow:
    if one.setting and one.setting.use_default:
        state = now.states.get((one.setting.guid, one.setting.prop.key))
        return one.row.model_copy(update={"after": state.value if state else None})
    if one.row.section:
        section = {**one.row.section, "after": section_of(now.leaves(one.row.guid))}
        return one.row.model_copy(update={"section": section})
    if one.creation is None or not exists(now.details.get(guid)):
        return _named(one.row, guid)
    return element_row(row_of(guid, now.details[guid]), guid, "create", after=one.row.after)


def _named(row: ChangeRow, guid: str | None) -> ChangeRow:
    return row.model_copy(update={"guid": guid}) if guid else row


def _lost_row(guid: str, baseline: Baseline) -> ChangeRow:
    known = baseline.watched.get(guid)
    row = baseline.listed[guid] if known is None else row_of(guid, {"type": known.kind, **known.before})
    return element_row(row, guid, "delete")


async def _surprises(
    instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow], baseline: Baseline, details: Mapping[str, dict]
) -> list[ChangeRow]:
    announced: dict[str, list[tuple[Any, Any]]] = {}
    for one in rows:
        if one.row.guid and (one.setting or one.certain == "partly"):
            announced.setdefault(one.row.guid, []).append((one.row.before, one.row.after))
    found = [
        change
        for guid, draft in baseline.watched.items()
        if exists(details.get(guid))
        for change in draft.surprises(leaves_of(details[guid]), tuple(announced.get(guid, ())))
    ]
    shown = await ShownFields.reading(instance, kinds_of(found))
    computed = [one.computed for one in rows if one.computed]
    surprising = [shown.row(one, row_of(one.guid, details[one.guid])) for one in found]
    return [row for row in surprising if not any(_says(row, one) for one in computed)]


def _says(row: ChangeRow, computed: Computed) -> bool:
    return computed.read.guid == row.guid and says_the_same(row.before, row.after, computed)

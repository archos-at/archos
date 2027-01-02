import re
from collections.abc import Callable, Collection, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from functools import partial
from typing import Any, Literal

from cad_connector.change_plan import Plan, PlannedStep, Setting, Untold, own_guid
from cad_connector.change_stages import Tried
from cad_connector.created_elements import Creation
from cad_connector.element_details import attributes_in, exists, read_details, row_of
from cad_connector.element_drafts import RUNS, TEXT, FieldChange
from cad_connector.height_references import HeightReferences, rule_of
from cad_connector.instances import Instance
from cad_connector.new_attributes import Made
from cad_connector.object_settings import WRITE, ObjectSettings
from cad_connector.property_catalogue import UNITS
from cad_connector.shown_fields import ShownFields, kinds_of
from cad_connector.standing_settings import COUNTERPARTS, RENAMINGS, Standing, StandingSettings, standing_settings
from cad_connector.values_after import Computed, says_the_same
from cad_connector.wire import CHANGE_ROWS, CallFailed, ChangeRow, ElementRow

WOULD_CHANGE, WOULD_DELETE = "wouldChange", "wouldDelete"
STORY, GONE_STORIES = "Story", "wouldDeleteStories"
TELLING = COUNTERPARTS.keys() | RENAMINGS.keys()
NOTHING_STANDS = StandingSettings()
NOTE_MISSING = (
    "{}: Archicad's rehearsal accepts this step but does not say what it changes, so the person would decide on a card "
    "that does not name it. Add `note`: one sentence in the person's language that names what this step changes or "
    "deletes, and where."
)
AUTOTEXT = re.compile(r"<[^<>\s][^<>]*>")
Place = tuple[int, int]
Certainty = Literal["wholly", "partly", "not"]


@dataclass(frozen=True)
class AnnouncedRow:
    row: ChangeRow
    change: FieldChange | None = None
    setting: Setting | None = None
    creation: Creation | None = None
    made: Made | None = None
    computed: Computed | None = None
    standing: Standing | None = None
    places: tuple[Place, ...] = ()
    certain: Certainty = "wholly"


async def announced_rows(instance: Instance, plan: Plan, tried: Tried) -> tuple[list[AnnouncedRow], dict[str, dict]]:
    changes = [change for draft in plan.drafts.values() for change in draft.changes()]
    kinds = kinds_of(changes) | {kind for one in plan.creations for kind, _, _ in attributes_in(dict(one.given))}
    shown = await ShownFields.reading(instance, kinds)
    places = _places(plan)
    stories = await _stories_told(instance, plan)
    deleted = dict.fromkeys(guid for step in plan.steps if step.action == "delete" for guid in _own(step.items))
    dependents = [guid for guid in _dependents(tried.answers.values()) if guid not in deleted]
    gone = await read_details(instance, dependents)
    settings = await ObjectSettings.reading(instance, _settings_told(plan, tried))
    standing = await standing_settings(instance, _steps_to_compare(plan))
    rows = [
        *(AnnouncedRow(_made_row(one), made=one) for one in plan.made),
        *(AnnouncedRow(one.row(shown), creation=one, places=((one.step, one.item),)) for one in plan.creations),
        *(AnnouncedRow(element_row(plan.elements.get(one), one, "delete"), places=places[one]) for one in deleted),
        *(AnnouncedRow(element_row(row_of(guid, one), guid, "delete")) for guid, one in gone.items() if exists(one)),
        *(gone_stories := list(_stories_gone(plan, tried, stories))),
        *_untold_rows(plan, tried, settings, standing, {number for one in gone_stories for number, _ in one.places}),
        *(
            AnnouncedRow(_told(plan, shown, one, places.get(one.guid, ())), change=one, places=places.get(one.guid, ()))
            for one in changes
            if one.guid not in deleted
        ),
        *_property_rows(plan),
    ]
    rows += _computed_rows(plan, tried, rows)
    details = plan.details | tried.values.details | gone
    parts = {guid: name for guid, one in details.items() if (name := part_of(one))}
    referenced = await _with_references(instance, rows, details)
    return [_with_part(one, parts) for one in referenced], gone


def refuse_unsaid_steps(plan: Plan, rows: Sequence[AnnouncedRow]) -> None:
    unsaid = {number for one in rows if one.certain == "not" for number, _ in one.places}
    for step in plan.steps:
        if step.number in unsaid and not step.note:
            raise CallFailed("invalid", NOTE_MISSING.format(step.said))


async def _stories_told(instance: Instance, plan: Plan) -> dict[int, str]:
    if not any(one.title == "DeleteStory" for one in plan.steps):
        return {}
    return {one.index: one.name for one in await instance.stories()}


def _stories_gone(plan: Plan, tried: Tried, names: Mapping[int, str]) -> Iterator[AnnouncedRow]:
    for step in plan.steps:
        answer = tried.checked.get(step.number, {})
        gone = [(one["name"], one["elementCount"]) for one in answer.get(GONE_STORIES, ())]
        if step.title == "DeleteStory" and "elementCount" in answer:
            index = step.params["storyIndex"]
            gone = [(names.get(index, str(index)), answer["elementCount"])]
        for name, elements in gone:
            known = ElementRow(guid="", type=STORY, element_id=name, story=None)
            row = element_row(known, None, "delete", before={"elements": elements})
            yield AnnouncedRow(row, places=((step.number, 0),), certain="not")


async def _with_references(
    instance: Instance, rows: Sequence[AnnouncedRow], details: Mapping[str, dict]
) -> Sequence[AnnouncedRow]:
    if not any(rule_of(one.row.field) for one in rows):
        return rows
    references = await HeightReferences.reading(instance)
    return [_referenced(one, references, details) for one in rows]


def _referenced(one: AnnouncedRow, references: HeightReferences, details: Mapping[str, dict]) -> AnnouncedRow:
    row = one.row
    found = references.of(row.field, row.story, details.get(row.guid or ""))
    return replace(one, row=row.model_copy(update={"measured_from": found})) if found else one


def _computed_rows(plan: Plan, tried: Tried, asked: Sequence[AnnouncedRow]) -> list[AnnouncedRow]:
    told: dict[str, list[ChangeRow]] = {}
    for one in asked:
        told.setdefault(one.row.guid or "", []).append(one.row)
    rows = [
        AnnouncedRow(_computed_row(plan, tried, one), computed=one)
        for one in tried.computed
        if not any(_tells(row, one) for row in told.get(one.read.guid, ()))
    ]
    return rows[: max(0, CHANGE_ROWS - len(asked))]


def _tells(row: ChangeRow, computed: Computed) -> bool:
    return row.field == computed.read.prop.key or says_the_same(row.before, row.after, computed)


def _computed_row(plan: Plan, tried: Tried, one: Computed) -> ChangeRow:
    guid, reached = one.read.guid, tried.values.details
    known = plan.elements.get(guid) or (row_of(guid, reached[guid]) if guid in reached else None)
    before, after, unit = tried.values.reported(one)
    field = one.read.prop.key
    return element_row(known, guid, "modify", field=field, before=before, after=after, unit=unit, follows=True)


def part_of(detail: Mapping[str, Any] | None) -> str | None:
    part = ((detail or {}).get("details") or {}).get("libPart") or {}
    return part.get("name") or None


def _with_part(one: AnnouncedRow, parts: Mapping[str, str]) -> AnnouncedRow:
    part = parts.get(one.row.guid or "")
    return replace(one, row=one.row.model_copy(update={"part": part})) if part else one


def _told(plan: Plan, shown: ShownFields, change: FieldChange, places: Sequence[Place]) -> ChangeRow:
    """The row of one field. What only a program can read is told in the words of the step it comes from."""
    row = shown.row(change, plan.elements[change.guid])
    if change.path in (TEXT, RUNS) and plan.drafts[change.guid].shows_model_values:
        after = "calculated" if AUTOTEXT.search(str(row.after)) else "own"
        return row.model_copy(update={"before_status": "calculated", "after_status": after})
    steps = {number for number, _ in places}
    note = next((one.note for one in plan.steps if one.number in steps and one.note), None)
    if note and row.before is None and _is_for_a_program(row.after):
        return row.model_copy(update={"field": note, "after": None})
    return row


def _is_for_a_program(value: Any) -> bool:
    return isinstance(value, dict) or (isinstance(value, list) and any(isinstance(one, dict | list) for one in value))


def _own(items: Iterable[dict]) -> Iterator[str]:
    return (guid for guid in map(own_guid, items) if guid)


def _places(plan: Plan) -> dict[str, tuple[Place, ...]]:
    found: dict[str, tuple[Place, ...]] = {}
    for step in plan.steps:
        for at, item in enumerate(step.items):
            if guid := own_guid(item):
                found[guid] = (*found.get(guid, ()), (step.number, at))
    return found


def _dependents(results: Iterable[dict]) -> list[str]:
    found = (one for response in results for one in response.get("deletedDependentElements", []))
    return list(dict.fromkeys(one["elementId"]["guid"].upper() for one in found))


def _made_row(made: Made) -> ChangeRow:
    return ChangeRow(guid=None, type=made.kind, element_id=made.name, story=None, action="create", kept=True)


def _settings_told(plan: Plan, tried: Tried) -> dict[str, list[Mapping[str, Any]]]:
    told: dict[str, list[Mapping[str, Any]]] = {}
    for one in plan.untold:
        if one.guid and one.step.command == WRITE:
            would = _would(tried.checked.get(one.step.number), one.item)
            told.setdefault(one.guid, []).extend(would.get(WOULD_CHANGE, {}).get("newValue", ()))
    return {guid: settings for guid, settings in told.items() if settings}


def _untold_rows(
    plan: Plan,
    tried: Tried,
    settings: ObjectSettings,
    standing: StandingSettings = NOTHING_STANDS,
    told_by_story: Collection[int] = (),
) -> Iterator[AnnouncedRow]:
    for one in plan.untold:
        if one.step.number in told_by_story and one.step.action == "delete":
            continue
        would = _would(tried.checked.get(one.step.number), one.item)
        named = _by_name
        if one.guid and one.step.command == WRITE:
            named = partial(settings.by_name, one.guid, one.step.items[one.item])
        known = plan.elements.get(one.guid) or _named(one)
        places = ((one.step.number, one.item),)
        told = _differences(would[WOULD_CHANGE], named) if WOULD_CHANGE in would else None
        for name, before, after in told or ():
            field = name or one.step.note or one.step.title
            row = element_row(known, one.guid, "modify", field=field, before=before, after=after)
            yield AnnouncedRow(row, places=places, certain="partly")
        if told is None:
            yield from (_standing_row(each) for each in standing.of(one))
        if told is None and not standing.says_all_of(one):
            row = element_row(known, one.guid, one.step.action, field=one.step.note or one.step.title)
            yield AnnouncedRow(row, places=places, certain="not")


def _steps_to_compare(plan: Plan) -> list[PlannedStep]:
    return list({one.step.number: one.step for one in plan.untold if one.step.title in TELLING}.values())


def _standing_row(one: Standing) -> AnnouncedRow:
    known = ElementRow(guid="", type=one.kind, element_id=one.name, story=None)
    row = element_row(known, None, "modify", field=one.field, before=one.before, after=one.after)
    return AnnouncedRow(row, standing=one, places=((one.step, one.item),))


async def still_open(instance: Instance, plan: Plan, tried: Tried) -> dict[Place, dict[str | None, Any]]:
    """What the dry runs would still change now that the steps ran, by place, with the value there is instead."""
    try:
        again = {
            step.number: await instance.archicad.call(step.command, step.as_dry_run)
            for step in plan.run
            if step.number in tried.checked
        }
    except CallFailed:
        return {}
    now = replace(tried, checked=again)
    found: dict[Place, dict[str | None, Any]] = {
        (one.step.number, one.item): {}
        for one in plan.untold
        if WOULD_CHANGE in _would(again.get(one.step.number), one.item)
    }
    for one in _untold_rows(plan, now, await ObjectSettings.reading(instance, _settings_told(plan, now))):
        if one.certain == "partly":
            found[one.places[0]][one.row.field] = one.row.before
    return found


def _named(one: Untold) -> ElementRow | None:
    item = one.step.items[one.item] if one.item < len(one.step.items) else one.step.params
    name = next((item[key] for key in ("name", "newName", "title", "id") if isinstance(item.get(key), str)), None)
    return None if name is None else ElementRow(guid="", type="", element_id=name, story=None)


def _would(answer: Mapping[str, Any] | None, at: int) -> Mapping[str, Any]:
    results = (answer or {}).get("executionResults", ())
    return results[at] if at < len(results) else answer or {}


def _differences(
    would: Mapping[str, Any], named: Callable[[Any], dict[str | None, Any]]
) -> list[tuple[str | None, Any, Any]] | None:
    """What a dry run says would change, by name. None where it says so only by GUIDs, which tell a person nothing."""
    old, new = named(would.get("oldValue")), named(would.get("newValue"))
    found = [(name, old.get(name), value) for name, value in new.items() if old.get(name) != value]
    unreadable = any(isinstance(value, dict | list) for _, *values in found for value in values)
    return None if unreadable else found


def _by_name(value: Any) -> dict[str | None, Any]:
    if isinstance(value, list):
        return {one["name"]: _plain(one) for one in value if isinstance(one, dict) and "name" in one}
    plain = _plain(value)
    return {name: _plain(one) for name, one in plain.items()} if isinstance(plain, dict) else {None: plain}


def _plain(value: Any) -> Any:
    if not isinstance(value, dict):
        return value
    return value.get("value", value.get("name", value))


def _property_rows(plan: Plan) -> list[AnnouncedRow]:
    number = plan.values.number if plan.values else 0
    return [
        AnnouncedRow(
            element_row(
                plan.elements.get(one.guid),
                one.guid,
                "set",
                field=one.prop.key,
                before=one.before,
                after=one.after,
                unit=UNITS.get(one.prop.base_type),
                **one.statuses,
            ),
            setting=one,
            places=((number, at),),
        )
        for at, one in enumerate(plan.changing)
    ]


def element_row(known: ElementRow | None, guid: str | None, action: str, **fields: Any) -> ChangeRow:
    if known is None:
        return ChangeRow(guid=guid, type=None, element_id=None, story=None, action=action, **fields)
    return ChangeRow(
        guid=guid, type=known.type or None, element_id=known.element_id, story=known.story, action=action, **fields
    )


def elements_in(rows: Sequence[AnnouncedRow]) -> dict[str | int | Place, list[int]]:
    found: dict[str | int | Place, list[int]] = {}
    for at, one in enumerate(rows):
        if one.made is None and one.computed is None:
            found.setdefault(one.row.guid or (at if one.standing is None else one.places[0]), []).append(at)
    return found

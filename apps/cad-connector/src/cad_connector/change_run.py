from collections.abc import Iterable
from contextlib import nullcontext
from dataclasses import dataclass, field, replace
from functools import partial
from typing import Any

from cad_connector.change_check import Baseline, Measured, forget, left_something, measure, take_baseline
from cad_connector.change_pictures import pictures_of, with_sections, zones_left_behind
from cad_connector.change_plan import Plan, element_label, make_plan
from cad_connector.change_rows import AnnouncedRow, announced_rows, elements_in, refuse_unsaid_steps
from cad_connector.change_stages import SPARE_SECONDS, Ran, Remaining, Tried, rehearse_steps, run_steps
from cad_connector.change_stories import refuse_hidden_stories, show_changing_story
from cad_connector.columns_in_place import put_columns_back
from cad_connector.groups_aside import groups_aside
from cad_connector.instances import BeforeWriting, Instance, as_the_preview_read_it
from cad_connector.layers_kept import KeptLayers, layers_kept
from cad_connector.new_attributes import NewAttributes, new_attributes
from cad_connector.phases import phase
from cad_connector.seen_previews import SeenPreview, digest
from cad_connector.story_plans import named_zones
from cad_connector.take_back import GONE, prospect
from cad_connector.undo_history import History, undo_name
from cad_connector.values_after import reached_by, values_to_read
from cad_connector.visible_story import StoryView, story_view
from cad_connector.wire import CHANGE_ROWS, Applied, ApplyInput, CallFailed, Changed, ChangeInput, Trail, Unrehearsed
from cad_connector.zone_updates import Zones, zones_brought_along

ANSWERED = ("archicad", "invalid", "refused", "drawing")
NAMED_IN_A_CONFLICT = 10
AGAIN = "Nothing was written. Preview the change again."
DRIFTED = f"The model changed in Archicad since the preview. {AGAIN}"
OTHER_CHANGE = f"This is not the change that was previewed. {AGAIN}"


@dataclass(frozen=True)
class Rehearsal:
    plan: Plan
    rows: tuple[AnnouncedRow, ...]
    seen: SeenPreview
    tried: Tried
    pictures: dict[str, Any] = field(default_factory=dict)
    way_back: dict[str, Any] = field(default_factory=dict)

    @property
    def unrehearsed(self) -> list[Unrehearsed]:
        steps = {one.number: one for one in self.plan.run}
        return [
            Unrehearsed(
                step=number,
                command=steps[number].command,
                note=steps[number].note,
                reason=why,
                touches=list(steps[number].touches) or None,
            )
            for number, why in sorted(self.tried.left_out.items())
        ]

    def as_result(self) -> dict:
        unrehearsed = [one.model_dump(by_alias=True) for one in self.unrehearsed]
        return {
            **({"rehearsed": False, "unrehearsed": unrehearsed} if unrehearsed else {}),
            "basis": self.seen.basis,
            "changes": [one.row.model_dump(by_alias=True) for one in self.rows],
            "unchanged": self.plan.unchanged,
            "elements": len(elements_in(self.rows)),
            **self.way_back,
            **self.pictures,
        }


async def rehearse(instance: Instance, wanted: ChangeInput, remaining: Remaining) -> Rehearsal:
    async with new_attributes(instance, wanted.steps) as new:
        with phase("plan"):
            plan = await make_plan(instance, wanted, new)
            await refuse_hidden_stories(instance, plan)
        rehearsal = await _previewed(instance, plan, wanted.title, remaining)
        refuse_unsaid_steps(plan, rehearsal.rows)
        return rehearsal


async def _previewed(instance: Instance, plan: Plan, title: str, remaining: Remaining) -> Rehearsal:
    began, held_up, revision = remaining(), instance.archicad.seconds_held_up, instance.revision
    async with story_view(instance) as view:
        await show_changing_story(view, plan)
        rehearsal = await _rehearsed(instance, plan, title, remaining)
    seconds = began - remaining() - (instance.archicad.seconds_held_up - held_up)
    with phase("zones"):
        zones = await zones_left_behind(instance, plan, rehearsal.rows)
    instance.previews.keep(replace(rehearsal.seen, seconds=seconds, revision=revision, zones=zones))
    with phase("picture"):
        tried = rehearsal.tried
        pictures = await pictures_of(instance, rehearsal.plan, rehearsal.rows, zones, tried.values, tried.values_read)
    return replace(rehearsal, pictures=pictures, way_back=prospect(plan, title))


async def _rehearsed(instance: Instance, plan: Plan, title: str, remaining: Remaining) -> Rehearsal:
    with phase("values"):
        reached = await reached_by(instance, _named_and_left_standing(plan), plan.drafts)
        values = await values_to_read(instance, reached, plan.details)
    with phase("rehearsal"):
        tried = await rehearse_steps(instance, plan, undo_name(title), remaining, values)
    return await _announced(instance, plan, tried)


def _named_and_left_standing(plan: Plan) -> list[str]:
    gone = {guid for step in plan.steps if step.action == "delete" for guid in step.touched()}
    named = [*plan.drafts, *(one.guid for one in plan.changing)]
    return [guid for guid in dict.fromkeys(named) if guid not in gone]


async def _announced(instance: Instance, plan: Plan, tried: Tried) -> Rehearsal:
    with phase("rows"):
        rows, gone = await announced_rows(instance, plan, tried)
        if len(rows) > CHANGE_ROWS:
            raise CallFailed("invalid", f"The change touches {len(rows)} items, more than {CHANGE_ROWS}. Split it.")
        rows = await with_sections(instance, plan, rows)
        return Rehearsal(plan, tuple(rows), replace(_seen(instance, plan, gone, rows), tried=tried), tried)


def _seen(instance: Instance, plan: Plan, gone: dict[str, dict], rows: Iterable[AnnouncedRow]) -> SeenPreview:
    """What the change rests on: per element its details where a step reaches it, and the values it replaces."""
    read: dict[str, list] = {}
    for guid, detail in (plan.details | gone).items():
        read.setdefault(guid, []).append({name: one for name, one in detail.items() if name != "drawIndex"})
    for one in plan.settings:
        read.setdefault(one.guid, []).append([one.prop.key, one.before, one.state is not None and one.state.is_default])
    states = {guid: digest(found) for guid, found in read.items()}
    labels = {guid: element_label(plan, guid) for guid in read}
    for one in (row.standing for row in rows if row.standing):
        place = f"{one.kind}/{one.key}/{one.field}"
        states[place], labels[place] = digest([one.before]), one.label
    return SeenPreview(instance.project_key, plan.commands_to_compare(), states, labels)


def _refuse_drift(previewed: SeenPreview | None, now: SeenPreview) -> None:
    moved = previewed.moved(now.states) if previewed else []
    if moved:
        more = f" and {len(moved) - NAMED_IN_A_CONFLICT} more" if len(moved) > NAMED_IN_A_CONFLICT else ""
        named = ", ".join(moved[:NAMED_IN_A_CONFLICT])
        raise CallFailed("drift", f"Changed in Archicad since the preview: {named}{more}. {AGAIN}")


async def apply(instance: Instance, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    async with story_view(instance) as view:
        with as_the_preview_read_it() if instance.revision_known else nullcontext():
            return await instance.archicad.once_free(lambda: _applied(view, wanted, remaining, before_writing))


async def _applied(view: StoryView, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    async with new_attributes(view.instance, wanted.steps) as new:
        return await _written(view, wanted, new, remaining, before_writing)


async def _written(
    view: StoryView, wanted: ApplyInput, new: NewAttributes, remaining: Remaining, before_writing: BeforeWriting
) -> dict:
    instance = view.instance
    previewed = instance.previews.get(wanted.basis)
    with phase("plan"):
        plan = await make_plan(instance, wanted, new)
    rehearsal, seconds = await _still_as_previewed(view, plan, wanted, previewed, remaining)
    name = undo_name(wanted.title)
    if not rehearsal.rows:
        return Applied(changes=[], verified=0, unverified=0, undo_name=name).model_dump(by_alias=True)
    with phase("zones"):
        zones = await _zones_beside(instance, rehearsal, previewed)
    with phase("baseline"):
        baseline = await take_baseline(instance, plan)
    if remaining() < seconds + SPARE_SECONDS:
        await forget(instance, baseline)
        raise CallFailed("timeout", "Too little time was left to run the change. Nothing was written.")
    try:
        await before_writing()
        new.stay = True
        history = await History.begun(instance, name)
        with phase("run"):
            ran, layers, zones = await _run(view, plan, baseline, zones, history, remaining, before_writing)
    except CallFailed as error:
        if error.code == "archicad" and not plan.rehearsable:
            error.changed = await _changed_anyway(instance, baseline)
        elif error.code in ANSWERED:
            await forget(instance, baseline)
        new.stay = new.stay and not (error.code in ANSWERED and error.changed == "none")
        raise
    instance.changed()
    with phase("read back"):
        measured = await measure(instance, plan, rehearsal.rows, rehearsal.tried, ran, baseline)
    return Applied(
        changes=measured.rows,
        verified=measured.verified,
        unverified=measured.unverified,
        undo_name=history.name if ran.is_one_undo_step else "",
        also_changed=[*layers.left, *measured.also_changed][:CHANGE_ROWS],
        elements=len(elements_in(rehearsal.rows)),
        confirmed_elements=measured.confirmed_elements,
        not_confirmed=measured.not_confirmed,
        outdated_zones=None if zones is None else named_zones(zones),
        zones_follow=True if zones else None,
        answered=measured.answered or None,
        missed=measured.missed or None,
        rehearsed=False if rehearsal.tried.left_out else None,
        **_way_back(history, plan, wanted.title, ran, baseline, measured),
    ).model_dump(by_alias=True)


async def _run(
    view: StoryView,
    plan: Plan,
    baseline: Baseline,
    zones: Zones | None,
    history: History,
    remaining: Remaining,
    before_writing: BeforeWriting,
) -> tuple[Ran, KeptLayers, Zones | None]:
    instance = view.instance
    ran, show = Ran(), partial(show_changing_story, view, plan)
    async with layers_kept(instance, plan.run) as layers:
        async with groups_aside(instance):
            await run_steps(instance, plan, plan.work, ran, history, remaining, before_writing, show)
            await put_columns_back(instance, plan, baseline, history, ran, remaining)
        if plan.finish and not ran.refused:
            await layers.put_back(instance)
            if zones:
                zones = await zones_brought_along(view, zones, history, remaining)
            await run_steps(instance, plan, plan.finish, ran, history, remaining, before_writing, show)
    history.restores = history.restores and not layers.switched
    return ran, layers, zones


def _way_back(
    history: History, plan: Plan, title: str, ran: Ran, baseline: Baseline, measured: Measured
) -> dict[str, Any]:
    told = prospect(plan, title, ran.answers.keys())
    if told["takeBack"] == "not":
        return told
    if not history.steps or not history.restores:
        return {"takeBack": "not", "stays": [title]}
    before = {one: GONE for one in measured.looks if " " not in one} | baseline.looks
    trail = Trail(name=history.name, steps=history.steps, below=history.below, before=before, after=measured.looks)
    return {"trail": trail} | told


async def _still_as_previewed(
    view: StoryView, plan: Plan, wanted: ApplyInput, previewed: SeenPreview | None, remaining: Remaining
) -> tuple[Rehearsal, float]:
    """The change as it was previewed, and the seconds Archicad needs for it. Runs it dry again only for another one."""
    instance, seen = view.instance, _seen(view.instance, plan, {}, ())
    _refuse_drift(previewed, seen)
    if previewed and seen.basis == wanted.basis and not any(one.action == "delete" for one in plan.steps):
        return await _announced(instance, plan, previewed.tried), previewed.seconds
    await show_changing_story(view, plan)
    began, held_up = remaining(), instance.archicad.seconds_held_up
    rehearsal = await _rehearsed(instance, plan, wanted.title, remaining)
    if rehearsal.seen.basis != wanted.basis:
        _refuse_drift(previewed, rehearsal.seen)
        if previewed is None or not previewed.covers(rehearsal.seen):
            raise CallFailed("drift", OTHER_CHANGE if previewed else DRIFTED)
    return rehearsal, began - remaining() - (instance.archicad.seconds_held_up - held_up)


async def _zones_beside(instance: Instance, now: Rehearsal, previewed: SeenPreview | None) -> Zones | None:
    known = instance.revision_known and previewed is not None and previewed.basis == now.seen.basis
    if known and previewed.zones is not None and previewed.revision == instance.revision:
        return previewed.zones
    return await zones_left_behind(instance, now.plan, now.rows)


async def _changed_anyway(instance: Instance, baseline: Baseline) -> Changed:
    """Whether a step Archicad refused left something behind all the same."""
    try:
        return "unknown" if baseline.state_id is None or await left_something(instance, baseline) else "none"
    except CallFailed:
        return "unknown"

from collections.abc import Callable
from contextlib import nullcontext
from dataclasses import dataclass, field, replace
from typing import Any

from cad_connector.archicad_port import ConnectionLost, NoAnswer, waiting_for_the_person
from cad_connector.change_check import elements_in, forget, measure, take_baseline
from cad_connector.change_pictures import pictures_of, with_sections, zones_left_behind
from cad_connector.change_plan import Plan, answered_items, element_label, item_label, make_plan
from cad_connector.change_rows import AnnouncedRow, announced_rows
from cad_connector.instances import BeforeWriting, Instance, as_the_preview_read_it
from cad_connector.phases import phase
from cad_connector.product import PRODUCT_NAME
from cad_connector.seen_previews import SeenPreview, digest
from cad_connector.story_plans import named_zones
from cad_connector.visible_story import StoryView, show_changing_story, story_view
from cad_connector.wire import CHANGE_ROWS, Applied, ApplyInput, CallFailed, ChangeInput
from cad_connector.zone_updates import Zones

EXECUTE = "app_execute_commands"
SPARE_SECONDS = 2.0
ANSWERED = ("archicad", "invalid", "refused", "drawing")
NAMED_IN_A_CONFLICT = 10
AGAIN = "Nothing was written. Preview the change again."
DRIFTED = f"The model changed in Archicad since the preview. {AGAIN}"
OTHER_CHANGE = f"This is not the change that was previewed. {AGAIN}"
OUTCOME_UNKNOWN = "The change was sent to Archicad, but no answer came back. Look at the model or its undo list."
Remaining = Callable[[], float]


@dataclass(frozen=True)
class Rehearsal:
    plan: Plan
    rows: tuple[AnnouncedRow, ...]
    seen: SeenPreview
    pictures: dict[str, Any] = field(default_factory=dict)

    def as_result(self) -> dict:
        return {
            "basis": self.seen.basis,
            "changes": [one.row.model_dump(by_alias=True) for one in self.rows],
            "unchanged": self.plan.unchanged,
            "elements": len(elements_in(self.rows)),
            **self.pictures,
        }


def undo_name(title: str) -> str:
    return f"{PRODUCT_NAME}: {title}"


async def rehearse(instance: Instance, wanted: ChangeInput, remaining: Remaining) -> Rehearsal:
    with phase("plan"):
        plan = await make_plan(instance, wanted)
    began, held_up, revision = remaining(), instance.archicad.seconds_held_up, instance.revision
    async with story_view(instance) as view:
        await show_changing_story(view, plan)
        view.may_stay = False
        rehearsal = await _rehearsed(instance, plan, wanted.title, remaining)
    seconds = began - remaining() - (instance.archicad.seconds_held_up - held_up)
    with phase("zones"):
        zones = await zones_left_behind(instance, plan, rehearsal.rows)
    instance.previews.keep(replace(rehearsal.seen, seconds=seconds, revision=revision, zones=zones))
    with phase("picture"):
        return replace(rehearsal, pictures=await pictures_of(instance, rehearsal.plan, rehearsal.rows, zones))


async def _rehearsed(instance: Instance, plan: Plan, title: str, remaining: Remaining) -> Rehearsal:
    with phase("rehearsal"):
        results = await _dry_run(instance, plan, title, remaining) if plan.commands() else []
    return await _announced(instance, plan, results)


async def _announced(instance: Instance, plan: Plan, results: list[dict]) -> Rehearsal:
    with phase("rows"):
        return await _told(instance, plan, results)


async def _told(instance: Instance, plan: Plan, results: list[dict]) -> Rehearsal:
    rows, gone = await announced_rows(instance, plan, results)
    if len(rows) > CHANGE_ROWS:
        raise CallFailed("invalid", f"The change touches {len(rows)} items, more than {CHANGE_ROWS}. Split it.")
    rows = await with_sections(instance, plan, rows)
    return Rehearsal(plan, tuple(rows), _seen(instance, plan, gone))


def _seen(instance: Instance, plan: Plan, gone: dict[str, dict]) -> SeenPreview:
    """What the change rests on: per element its details where a step reaches it, and the values it replaces."""
    read: dict[str, list] = {}
    for guid, detail in (plan.details | gone).items():
        read.setdefault(guid, []).append({name: one for name, one in detail.items() if name != "drawIndex"})
    for one in plan.settings:
        read.setdefault(one.guid, []).append([one.prop.key, one.before, one.state is not None and one.state.is_default])
    states = {guid: digest(found) for guid, found in read.items()}
    labels = {guid: element_label(plan, guid) for guid in read}
    return SeenPreview(instance.project_key, plan.commands(), states, labels)


async def _dry_run(instance: Instance, plan: Plan, title: str, remaining: Remaining) -> list[dict]:
    asked = {"commands": plan.commands(), "undoName": undo_name(title), "dryRun": True}
    try:
        answer = await instance.archicad.send(EXECUTE, {**asked}, None, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", "Archicad did not finish the rehearsal in time.") from error
    return _batch_results(plan, dict(answer.content))


def _batch_results(plan: Plan, answer: dict) -> list[dict]:
    results = answer["results"]
    if answer["success"]:
        return [one["response"] for one in results]
    failure = answer["failure"]
    if not answer.get("rolledBack"):
        raise CallFailed("invalid", failure["message"])
    at = failure["commandIndex"]
    refused = _refused_item(results[at]["response"]) if at < len(results) else None
    if refused is None:
        raise CallFailed("archicad", failure["message"])
    position, reason = refused
    raise CallFailed("archicad", f"Archicad refused {item_label(plan, at, position)}: {reason}")


def _refused_item(response: dict) -> tuple[int, str] | None:
    for at, item in answered_items(response):
        if "error" in item:
            return at, item["error"]["message"]
    return None


def _refuse_drift(previewed: SeenPreview | None, now: SeenPreview) -> None:
    moved = previewed.moved(now.states) if previewed else []
    if moved:
        more = f" and {len(moved) - NAMED_IN_A_CONFLICT} more" if len(moved) > NAMED_IN_A_CONFLICT else ""
        named = ", ".join(moved[:NAMED_IN_A_CONFLICT])
        raise CallFailed("drift", f"Changed in Archicad since the preview: {named}{more}. {AGAIN}")


async def apply(instance: Instance, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    async with story_view(instance) as view:
        try:
            with as_the_preview_read_it() if instance.revision_known else nullcontext():
                return await instance.archicad.once_free(lambda: _applied(view, wanted, remaining, before_writing))
        except CallFailed:
            view.may_stay = False
            raise


async def _applied(view: StoryView, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    instance = view.instance
    previewed = instance.previews.get(wanted.basis)
    with phase("plan"):
        plan = await make_plan(instance, wanted)
    rehearsal, seconds = await _still_as_previewed(view, plan, wanted, previewed, remaining)
    name = undo_name(wanted.title)
    if not rehearsal.rows:
        return Applied(changes=[], verified=0, unverified=0, undo_name=name).model_dump(by_alias=True)
    with phase("zones"):
        zones = await _zones_beside(instance, rehearsal, previewed)
    with phase("baseline"):
        baseline = await take_baseline(instance, plan)
    await show_changing_story(view, plan)
    if remaining() < seconds + SPARE_SECONDS:
        await forget(instance, baseline)
        raise CallFailed("timeout", "Too little time was left to run the change. Nothing was written.")
    try:
        await before_writing()
        with waiting_for_the_person(None), phase("run"):
            results = await _run_once(instance, plan, name, remaining)
    except CallFailed as error:
        if error.code in ANSWERED:
            await forget(instance, baseline)
        raise
    instance.changed()
    with phase("read back"):
        measured = await measure(instance, plan, rehearsal.rows, results, baseline)
    return Applied(
        changes=measured.rows,
        verified=measured.verified,
        unverified=len(measured.not_confirmed),
        undo_name=name,
        also_changed=measured.also_changed,
        elements=len(elements_in(rehearsal.rows)),
        confirmed_elements=measured.confirmed_elements,
        not_confirmed=measured.not_confirmed,
        outdated_zones=None if zones is None else named_zones(zones),
        zones_follow=True if zones else None,
    ).model_dump(by_alias=True)


async def _still_as_previewed(
    view: StoryView, plan: Plan, wanted: ApplyInput, previewed: SeenPreview | None, remaining: Remaining
) -> tuple[Rehearsal, float]:
    """The change as it was previewed, and the seconds Archicad needs for it. Runs it dry again only for another one."""
    instance, seen = view.instance, _seen(view.instance, plan, {})
    _refuse_drift(previewed, seen)
    if previewed and seen.basis == wanted.basis and not any(one.action == "delete" for one in plan.steps):
        return await _announced(instance, plan, []), previewed.seconds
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


async def _run_once(instance: Instance, plan: Plan, name: str, remaining: Remaining) -> list[dict]:
    asked = {"commands": plan.commands(), "undoName": name}
    try:
        answer = await instance.archicad.send(EXECUTE, asked, None, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", OUTCOME_UNKNOWN, "unknown") from error
    except ConnectionLost as error:
        raise CallFailed("unavailable", OUTCOME_UNKNOWN, "unknown") from error
    except CallFailed as error:
        if error.code == "archicad":
            raise CallFailed("archicad", error.message, "unknown") from error
        raise
    return _batch_results(plan, dict(answer.content))

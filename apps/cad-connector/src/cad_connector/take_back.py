from collections.abc import Collection, Iterable, Mapping

from cad_connector.change_plan import Plan
from cad_connector.command_policy import command_policy
from cad_connector.element_details import exists, read_details
from cad_connector.element_reads import named_properties
from cad_connector.instances import BeforeWriting, Instance
from cad_connector.persons_selection import same_selection
from cad_connector.property_states import PropertyState, read_states
from cad_connector.seen_previews import digest
from cad_connector.undo_history import REDO, menu_text, redo_steps, undo_steps
from cad_connector.visible_story import same_view
from cad_connector.wire import TakenBack, Trail

GONE = ""
LOOK_LENGTH = 16
Looks = Mapping[str, str]


def prospect(plan: Plan, title: str, ran: Collection[int] | None = None) -> dict:
    """What Archicad's own undo would give back of this change, and in words what would stay."""
    steps = [one for one in plan.steps if ran is None or one.number in ran]
    undo = {one.number: command_policy().commands[one.command].undo for one in steps}
    if "fails" in undo.values() or (ran is None and None in undo.values()):
        return {"takeBack": "not", "stays": [title]}
    stays = [one.note or title for one in steps if undo[one.number] != "restores"]
    stays += [one.name for one in plan.made]
    given_back = bool(plan.changing) or "restores" in undo.values()
    return {
        "takeBack": "whole" if not stays else "partly" if given_back else "not",
        "stays": list(dict.fromkeys(stays)),
    }


def looks_of(details: Mapping[str, dict | None], states: Mapping[tuple[str, str], PropertyState | None]) -> Looks:
    """A short mark per element, and per value of one, that is another as soon as any of it is."""
    elements = {
        guid: {name: one for name, one in (all_ or {}).items() if name != "drawIndex"} for guid, all_ in details.items()
    }
    return {guid: digest(one)[:LOOK_LENGTH] if exists(one) else GONE for guid, one in elements.items()} | {
        f"{guid} {key}": digest([one.value, one.is_default])[:LOOK_LENGTH] for (guid, key), one in states.items() if one
    }


async def take_back(instance: Instance, trail: Trail, before_writing: BeforeWriting) -> TakenBack:
    """Has Archicad undo a change that is still its last step, and do it again when it was another one's step."""
    now = await _looks_now(instance, trail.before)
    does_something = trail.before != trail.after
    if does_something and not _other(trail.before, now):
        return TakenBack(taken_back=True)
    not_last = TakenBack(taken_back=False, why="not_last", elements=_other(trail.after, now))
    if not trail.steps or await menu_text(instance) != trail.steps[-1]:
        return not_last
    await before_writing()
    async with same_selection(instance) as chosen, same_view(instance):
        next_redo = await menu_text(instance, REDO) or ""
        undone = await undo_steps(instance, trail.steps)
        await chosen.put_back()
        instance.changed()
        now = await _looks_now(instance, trail.before)
        is_whole = len(undone) == len(trail.steps) and await menu_text(instance) == trail.below
        nothing_moved = does_something and bool(trail.after) and not _other(trail.after, now)
        if not is_whole or nothing_moved:
            await redo_steps(instance, undone, next_redo)
            instance.changed()
            return not_last
    left = _other(trail.before, now)
    return TakenBack(taken_back=not left, why="differs" if left else None, elements=left)


def elements_of(trail: Trail) -> list[str]:
    return list(dict.fromkeys(one.partition(" ")[0] for one in trail.before))


async def _looks_now(instance: Instance, known: Iterable[str]) -> Looks:
    places = [one.partition(" ") for one in known]
    properties = await named_properties(instance, list(dict.fromkeys(key for _, _, key in places if key)))
    states = await read_states(instance, [(guid, properties[key]) for guid, _, key in places if key])
    return looks_of(await read_details(instance, [guid for guid, _, key in places if not key]), states)


def _other(wanted: Looks, now: Looks) -> list[str]:
    return list(dict.fromkeys(one.partition(" ")[0] for one, look in wanted.items() if now.get(one, GONE) != look))

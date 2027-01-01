from collections.abc import Awaitable, Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from functools import partial
from itertools import accumulate, groupby
from typing import Any

from cad_connector.archicad_port import ConnectionLost, NoAnswer, WrongMoment, waiting_for_the_person
from cad_connector.change_plan import DRY_RUN, Plan, PlannedStep, answered_items, item_label
from cad_connector.instances import BeforeWriting, Instance
from cad_connector.step_references import at_path, referred_to, with_references
from cad_connector.step_schema import REFERENCE
from cad_connector.undo_history import EXECUTE, History
from cad_connector.values_after import NOTHING_READ, Computed, ValuesAfter
from cad_connector.wire import CallFailed
from cad_connector.zone_updates import UPDATE as UPDATE_ZONES, update_named_rooms

SPARE_SECONDS = 2.0
OUTCOME_UNKNOWN = "The change was sent to Archicad, but no answer came back. Look at the model or its undo list."
NO_REHEARSAL = "Archicad cannot rehearse this command."
RESTS_ON = "It uses what step {} makes, which Archicad cannot rehearse."
UNPROVEN = "Archicad checked the elements. Whether it accepts the new ones shows only when it makes them."
ONLY_AFTER = "Archicad refuses it in the rehearsal, where step {} has not run: {}"
NOT_TRIED = "This was not carried out."
TOO_LATE = "Too little time was left."
DRAWING_MEANWHILE = "The person began to draw in Archicad and did not finish in time, so this was not carried out."
NAMED_CHARACTERS = 1_200
Remaining = Callable[[], float]
ShowStory = Callable[[Sequence[PlannedStep]], Awaitable[None]]


@dataclass(frozen=True)
class Refusal:
    step: PlannedStep
    item: int | None
    message: str

    def label(self, plan: Plan) -> str:
        return self.step.said if self.item is None else item_label(plan, self.step, self.item)


def _refused(plan: Plan, refusals: Sequence[Refusal]) -> CallFailed:
    """Every element at once, so that whoever leaves them out does not have to find them one by one."""
    labels: dict[str, list[str]] = {}
    for one in refusals:
        labels.setdefault(one.message, []).append(one.label(plan))
    room = NAMED_CHARACTERS // len(labels)
    return CallFailed(
        "archicad", " ".join(f"Archicad refused {_named(some, room)}: {why}" for why, some in labels.items())
    )


def _named(labels: Sequence[str], room: int) -> str:
    fitting = [one for one, end in zip(labels, accumulate(map(len, labels)), strict=True) if end <= room] or labels[:1]
    more = len(labels) - len(fitting)
    return "; ".join(fitting) + (f" and {more} more" if more else "")


@dataclass
class Tried:
    """What the rehearsal answered per step, and why the others could not be rehearsed."""

    answers: dict[int, dict] = field(default_factory=dict)
    checked: dict[int, dict] = field(default_factory=dict)
    left_out: dict[int, str] = field(default_factory=dict)
    values: ValuesAfter = NOTHING_READ
    values_answer: dict | None = None

    @property
    def computed(self) -> list[Computed]:
        return self.values.computed(self.values_answer)

    @property
    def values_read(self) -> dict[str, int] | None:
        return self.values.told(self.values_answer is not None)


@dataclass
class Ran:
    answers: dict[int, dict] = field(default_factory=dict)
    refused: list[Refusal] = field(default_factory=list)
    batches: int = 0
    alone: int = 0

    @property
    def is_one_undo_step(self) -> bool:
        return self.batches == 1 and not self.alone

    def why_not(self, step: int, item: int) -> str | None:
        own = (one for one in self.refused if one.step.number == step)
        said = (one.message for one in own if one.item in (None, item) or one.item >= len(one.step.items))
        return next(said, None if step in self.answers else NOT_TRIED)


async def rehearse_steps(
    instance: Instance, plan: Plan, title: str, remaining: Remaining, values: ValuesAfter = NOTHING_READ
) -> Tried:
    tried = Tried()
    for step in plan.run:
        if why := _why_not(step, tried.left_out):
            tried.left_out[step.number] = why
    batch = [one for one in plan.run if one.number not in tried.left_out]
    if batch:
        last = values if values.reads else None
        tried.answers, refusals, read = await _batch(instance, batch, title, remaining, True, last)
        tried.values, tried.values_answer = read or (values, None)
        if refusals:
            first = refusals[0]
            before = plan.before(first.step, tried.left_out)
            if not before:
                raise _refused(plan, refusals)
            why = ONLY_AFTER.format(max(before) + 1, first.message)
            tried.left_out |= {one.number: why for one in batch[batch.index(first.step) :]}
    open_steps = tried.left_out.keys() | {one.step.number for one in plan.untold}
    for step in plan.run:
        if step.runs_dry and step.number in open_steps and not referred_to(step.params):
            await _check_dry(instance, plan, step, tried, remaining)
    return tried


def _why_not(step: PlannedStep, left_out: Mapping[int, str]) -> str | None:
    if not step.rehearsed:
        return NO_REHEARSAL
    needed = referred_to(step.params) & left_out.keys()
    return RESTS_ON.format(min(needed) + 1) if needed else None


async def _check_dry(instance: Instance, plan: Plan, step: PlannedStep, tried: Tried, remaining: Remaining) -> None:
    try:
        found = await instance.archicad.send(step.command, step.as_dry_run, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", "Archicad did not finish the rehearsal in time.") from error
    answer = dict(found.content)
    if (refusals := _refusals(step, answer)) and step.rehearsed:
        return
    if refusals:
        before = plan.before(step, tried.left_out)
        if not before:
            raise _refused(plan, refusals)
        tried.left_out[step.number] = ONLY_AFTER.format(max(before) + 1, refusals[0].message)
        return
    tried.checked[step.number] = answer
    if step.recreates:
        tried.left_out[step.number] = UNPROVEN
    else:
        tried.left_out.pop(step.number, None)


async def run_steps(
    instance: Instance,
    plan: Plan,
    steps: Sequence[PlannedStep],
    ran: Ran,
    history: History,
    remaining: Remaining,
    before_writing: BeforeWriting,
    show: ShowStory,
) -> None:
    """Runs what can be undone in one step together and the rest one by one, and stops at the first refusal."""
    for stage in _stages(steps):
        begun = bool(ran.answers)
        try:
            if begun and remaining() < SPARE_SECONDS:
                raise CallFailed("timeout", TOO_LATE)
            if begun:
                await before_writing()
            run = partial(run_stage, instance, plan, stage, history.name, ran, remaining)
            attempt = partial(_run_shown, show, run, stage)
            await (instance.archicad.once_free(attempt) if begun else attempt())
            await history.after(None if stage[0].rehearsed else stage[0].command, refused=bool(ran.refused))
        except NoAnswer as error:
            raise CallFailed("timeout", OUTCOME_UNKNOWN, "unknown") from error
        except ConnectionLost as error:
            raise CallFailed("unavailable", OUTCOME_UNKNOWN, "unknown") from error
        except CallFailed as error:
            if not begun:
                raise
            ran.refused.append(Refusal(stage[0], None, DRAWING_MEANWHILE if error.code == "drawing" else error.message))
        if ran.refused:
            break
    if ran.refused and not _did_something(ran):
        raise _refused(plan, ran.refused)
    if ran.refused:
        ran.refused += [Refusal(one, None, NOT_TRIED) for one in plan.run if not _was_tried(ran, one)]


def _was_tried(ran: Ran, step: PlannedStep) -> bool:
    return step.number in ran.answers or any(one.step.number == step.number for one in ran.refused)


def _did_something(ran: Ran) -> bool:
    refused = {(one.step.number, one.item) for one in ran.refused}
    return any(
        (number, at) not in refused for number, answer in ran.answers.items() for at in _places(answer, number, refused)
    )


def _places(answer: dict, number: int, refused: set) -> set[int | None]:
    return {at for at, _ in answered_items(answer)} or ({None} - {one for step, one in refused if step == number})


def _stages(steps: Sequence[PlannedStep]) -> Iterator[list[PlannedStep]]:
    for together, some in groupby(steps, key=lambda one: one.rehearsed):
        if together:
            yield list(some)
        else:
            yield from ([one] for one in some)


async def _run_shown(show: ShowStory, run: Callable[[], Awaitable[None]], stage: Sequence[PlannedStep]) -> None:
    await show(stage)
    await run()


async def run_stage(
    instance: Instance, plan: Plan, stage: Sequence[PlannedStep], name: str, ran: Ran, remaining: Remaining
) -> None:
    with waiting_for_the_person(None):
        if stage[0].rehearsed:
            named = f"{name} ({ran.batches + 1})" if ran.batches else name
            answers, refusals, _ = await _batch(instance, stage, named, remaining, before=ran.answers)
            ran.batches += not refusals
            ran.answers |= {} if refusals else answers
            ran.refused += refusals
            return
        (step,) = stage
        params = None if step.bare else with_references(step.params, partial(at_path, ran.answers))
        if step.command == UPDATE_ZONES:
            answer = await update_named_rooms(instance, params or {}, remaining)
        else:
            answer = dict((await instance.archicad.send(step.command, params, remaining())).content)
    ran.alone += 1
    ran.answers[step.number] = answer
    ran.refused += _refusals(step, ran.answers[step.number])


async def _batch(
    instance: Instance,
    steps: Sequence[PlannedStep],
    name: str,
    remaining: Remaining,
    dry: bool = False,
    last: ValuesAfter | None = None,
    before: Mapping[int, dict] = {},
    narrowed: bool = False,
) -> tuple[dict[int, dict], list[Refusal], tuple[ValuesAfter, dict] | None]:
    commands = [*_together(steps, before), *([last.command] if last else [])]
    asked = {"commands": commands, "undoName": name} | ({DRY_RUN: True} if dry else {})
    try:
        answer = dict((await instance.archicad.send(EXECUTE, asked, remaining())).content)
    except NoAnswer as error:
        if dry:
            raise CallFailed("timeout", "Archicad did not finish the rehearsal in time.") from error
        raise
    except (WrongMoment, ConnectionLost):
        raise
    except CallFailed as error:
        if error.code == "archicad" and not dry:
            raise CallFailed("archicad", error.message, "unknown") from error
        if last and error.code in ("archicad", "invalid"):
            return await _batch(instance, steps, name, remaining, dry, None, before)
        raise
    results = {step.number: one["response"] for step, one in zip(steps, answer["results"], strict=False)}
    read = answer["results"][len(steps)]["response"] if last and len(answer["results"]) > len(steps) else None
    if answer["success"]:
        return results, [], (last, read) if last and read is not None else None
    failure = answer["failure"]
    if last and failure.get("commandIndex", -1) >= len(steps):
        kept = None if narrowed or read is None else last.without_refused(read)
        again = kept if kept and kept.reads and len(kept.reads) < len(last.reads) else None
        return await _batch(instance, steps, name, remaining, dry, again, before, narrowed=True)
    if not answer.get("rolledBack"):
        raise CallFailed("invalid", failure["message"])
    step = steps[failure["commandIndex"]]
    return results, _refusals(step, results.pop(step.number, {})) or [Refusal(step, None, failure["message"])], None


def _together(steps: Sequence[PlannedStep], before: Mapping[int, dict]) -> list[dict]:
    places = {one.number: at for at, one in enumerate(steps)}

    def found(number: int, path: str) -> Any:
        if number in places:
            return {REFERENCE: {"commandIndex": places[number], "path": path}}
        return at_path(before, number, path)

    return [{"command": one.title, "parameters": with_references(one.params, found)} for one in steps]


def _refusals(step: PlannedStep, answer: Mapping[str, Any]) -> list[Refusal]:
    if isinstance(answer.get("error"), dict):
        return [Refusal(step, None, answer["error"]["message"])]
    return [Refusal(step, at, one["error"]["message"]) for at, one in answered_items(answer) if "error" in one]

import logging
from collections.abc import AsyncIterator, Iterable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from functools import partial

from cad_connector.command_policy import command_policy
from cad_connector.command_reads import reviewed_schema
from cad_connector.instances import Instance
from cad_connector.seen_previews import digest
from cad_connector.step_references import at_path, referred_to, refuse_wrong_references, with_references
from cad_connector.step_schema import params_problem
from cad_connector.wire import CallFailed, Step

DELETE = "attributes_delete_attributes"
OVERWRITES = "overwriteExisting"
log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Made:
    number: int
    kind: str
    name: str
    guid: str


@dataclass
class NewAttributes:
    made: list[Made] = field(default_factory=list)
    answers: dict[int, dict] = field(default_factory=dict)
    stand_ins: dict[str, str] = field(default_factory=dict)
    stay: bool = False


@asynccontextmanager
async def new_attributes(instance: Instance, steps: Sequence[Step]) -> AsyncIterator[NewAttributes]:
    """The attributes a change brings along. Archicad makes them outside the batch it rolls back, so they go again."""
    found = NewAttributes()
    try:
        for number, step in enumerate(steps):
            if kind := _makes(step, found):
                await _make(instance, number, step, kind, found)
        yield found
    finally:
        if found.made and not found.stay:
            await _take_away(instance, found.made)


def _makes(step: Step, found: NewAttributes) -> str | None:
    command = command_policy().commands.get(step.command)
    if command is None or command.makes is None or step.params.get(OVERWRITES):
        return None
    return command.makes if all(one in found.answers for one in referred_to(step.params)) else None


async def _make(instance: Instance, number: int, step: Step, kind: str, found: NewAttributes) -> None:
    said = f"Step {number + 1}, {step.command}"
    command_policy().allowed(step.command, ("change",), instance.version)
    refuse_wrong_references(said, number, step.params)
    if problem := params_problem(await reviewed_schema(instance, step.command), step.params):
        raise CallFailed("invalid", f"{said}: {problem}.")
    items = next(one for one in step.params.values() if isinstance(one, list))
    await _refuse_taken_names(instance, said, kind, [one["name"] for one in items])
    params = with_references(step.params, partial(at_path, found.answers))
    answer = await instance.archicad.call(step.command, params)
    instance.attribute_caches.pop(kind, None)
    found.answers[number] = answer
    for item, one in zip(items, answer["attributeIds"], strict=True):
        if "attributeId" in one:
            guid = one["attributeId"]["guid"].upper()
            found.made.append(Made(number, kind, item["name"], guid))
            found.stand_ins[guid] = digest([kind, item])
    for item, one in zip(items, answer["attributeIds"], strict=True):
        if "error" in one:
            raise CallFailed("archicad", f"{said}: Archicad did not create {item['name']!r}: {one['error']['message']}")


async def _refuse_taken_names(instance: Instance, said: str, kind: str, names: Iterable[str]) -> None:
    known = (await instance.attributes(kind, renewed=True)).by_name
    if taken := [one for one in names if one in known]:
        there = ", ".join(repr(one) for one in taken)
        raise CallFailed("invalid", f"{said}: the project has {there} already. Use it by its name, or name this anew.")


async def _take_away(instance: Instance, made: Sequence[Made]) -> None:
    gone = [{"attributeType": one.kind, "attributeId": {"attributeId": {"guid": one.guid}}} for one in reversed(made)]
    for one in made:
        instance.attribute_caches.pop(one.kind, None)
    try:
        answer = await instance.archicad.call(DELETE, {"attributesToDelete": gone})
        failed = [one for one in answer["executionResults"] if not one["success"]]
    except CallFailed as error:
        failed = [error.message]
    if failed:
        log.warning("An attribute made for a preview stayed in the project: %s", failed)

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable, Set
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from cad_connector import (
    change_run,
    command_reads,
    element_reads,
    file_in_folder,
    model_overview,
    model_publish,
    model_show,
    phases,
    take_back,
    wire,
    zone_updates,
)
from cad_connector.archicad_port import waiting_for_the_person
from cad_connector.failures import note_failure
from cad_connector.instances import BeforeWriting, Instance, OpenInstances
from cad_connector.machine_files import place_of
from cad_connector.undo_history import title_in
from cad_connector.wire import RESULT_BYTES, CallFailed

log = logging.getLogger(__name__)
ANSWER_SPARE_SECONDS = 2.0
TIMED = frozenset({"rehearse", "apply", "zones", "undo"})
WRITES = frozenset({"apply", "undo"})
LEFT_OUT_IN_TURN = ("furtherPlans", "plan", "composites")
LISTED = ("changes", "alsoChanged")
FAILURES = frozenset({"notConfirmed", "missed"})


@dataclass(frozen=True)
class CallContext:
    instance: Instance
    ends_at: float
    send_file: model_publish.SendFile
    still_connected: BeforeWriting

    def remaining(self) -> float:
        return max(0.0, self.ends_at - time.monotonic())


Handler = Callable[[CallContext, Any], Awaitable[dict]]


async def _rehearse(context: CallContext, wanted: wire.ChangeInput) -> dict:
    with context.instance.archicad.changing(context.remaining):
        return (await change_run.rehearse(context.instance, wanted, context.remaining)).as_result()


async def _apply(context: CallContext, wanted: wire.ApplyInput) -> dict:
    with context.instance.archicad.changing(context.remaining):
        applied = await change_run.apply(context.instance, wanted, context.remaining, context.still_connected)
    context.instance.applied(wanted.title, applied)
    return never_too_large(applied, wanted.title)


async def _update_zones(context: CallContext, wanted: wire.ZonesInput) -> dict:
    with context.instance.archicad.changing(context.remaining):
        return await zone_updates.update_zones(context.instance, wanted, context.remaining, context.still_connected)


async def _undo(context: CallContext, wanted: wire.UndoInput) -> dict:
    with context.instance.archicad.changing(context.remaining):
        found = await take_back.take_back(context.instance, wanted.trail, context.still_connected)
    if found.taken_back:
        context.instance.taken_back(title_in(wanted.trail.name), take_back.elements_of(wanted.trail))
    return found.model_dump(by_alias=True)


KINDS: dict[str, tuple[type[wire.Wire], Handler]] = {
    "overview": (wire.OverviewInput, lambda at, _: model_overview.read_overview(at.instance)),
    "elements": (wire.ElementsInput, lambda at, wanted: element_reads.read_elements(at.instance, wanted)),
    "properties": (wire.PropertiesInput, lambda at, wanted: element_reads.read_properties(at.instance, wanted)),
    "commands": (wire.CommandsInput, lambda at, wanted: command_reads.list_commands(at.instance, wanted)),
    "command": (wire.CommandInput, lambda at, wanted: command_reads.describe_command(at.instance, wanted)),
    "call": (wire.CallInput, lambda at, wanted: command_reads.call_command(at.instance, wanted)),
    "rehearse": (wire.ChangeInput, _rehearse),
    "apply": (wire.ApplyInput, _apply),
    "show": (wire.ShowInput, lambda at, wanted: model_show.show(at.instance, wanted)),
    "zones": (wire.ZonesInput, _update_zones),
    "undo": (wire.UndoInput, _undo),
    "publish": (
        wire.PublishInput,
        lambda at, wanted: model_publish.publish(at.instance, wanted, at.remaining(), at.send_file),
    ),
    "reveal": (wire.RevealInput, lambda _, wanted: file_in_folder.reveal(wanted)),
}


async def run_call(
    call: wire.Call,
    seconds: float,
    open_instances: OpenInstances,
    send_file: model_publish.SendFile,
    still_connected: BeforeWriting,
) -> wire.Completed | wire.Failed:
    started = time.monotonic()
    try:
        with phases.measuring() as measured:
            result = await _run(
                call, started + seconds - ANSWER_SPARE_SECONDS, open_instances, send_file, still_connected
            )
        outcome: wire.Completed | wire.Failed = wire.Completed(result=result)
        ended = "completed"
    except CallFailed as error:
        outcome, ended = _failed(error), error.code
    except Exception as error:
        log.error("A %s call failed in the connector: %s at %s", call.kind, type(error).__name__, place_of(error))
        note_failure(error, call.kind)
        changed = "unknown" if call.kind in WRITES else "none"
        fault = CallFailed("internal", f"The connector failed ({type(error).__name__}).", changed)
        outcome, ended = _failed(fault), "internal"
    spent = f" ({measured.told()})" if call.kind in TIMED else ""
    log.info("Call %s %s: %s in %.0f ms%s", call.id, call.kind, ended, (time.monotonic() - started) * 1000, spent)
    return outcome


async def _run(call: wire.Call, ends_at: float, open_instances: OpenInstances, send_file, still_connected) -> dict:
    if ends_at <= time.monotonic():
        raise CallFailed("timeout", "The deadline had passed when the call arrived. Nothing ran.")
    if call.kind not in KINDS:
        raise CallFailed("invalid", f"This connector does not know the call {call.kind}. It may need an update.")
    model, handler = KINDS[call.kind]
    try:
        wanted = model.model_validate(call.input)
    except ValidationError as error:
        raise CallFailed("invalid", _explained(error)) from error
    context = CallContext(open_instances.find(call.instance_id), ends_at, send_file, still_connected)
    if call.kind in WRITES:
        with waiting_for_the_person(context.remaining):
            with phases.phase("project"):
                await context.instance.confirm_project()
            return await handler(context, wanted)
    try:
        async with asyncio.timeout_at(asyncio.get_running_loop().time() + context.remaining()):
            with waiting_for_the_person(context.remaining):
                with phases.phase("project"):
                    await context.instance.confirm_project()
                return _small_enough(await handler(context, wanted))
    except TimeoutError as error:
        raise CallFailed("timeout", "The deadline passed before Archicad was done.") from error


def never_too_large(applied: dict, title: str) -> dict:
    """The change is in the model, so its answer must arrive. The preview has its rows, but no GUID of a new element."""
    made_something = any(one["action"] == "create" for one in applied["changes"])
    for name in sorted(LISTED, key=lambda name: made_something and name == "changes"):
        if _bytes(applied) <= RESULT_BYTES:
            return applied
        applied = applied | ({name: []} if name in applied else {})
    lost = {"takeBack": "not", "stays": [title]}
    shorter = [
        _without(applied, FAILURES),
        _without(applied, {"trail"}) | lost,
        _without(applied, {"trail"} | FAILURES) | lost,
    ]
    return next((one for one in [applied, *shorter] if _bytes(one) <= RESULT_BYTES), shorter[-1])


def _without(result: dict, names: Set[str]) -> dict:
    return {name: value for name, value in result.items() if name not in names}


def _small_enough(result: dict) -> dict:
    size = _bytes(result)
    for name in LEFT_OUT_IN_TURN:
        if size > RESULT_BYTES and name in result:
            result = {one: value for one, value in result.items() if one != name}
            size = _bytes(result)
    if size > RESULT_BYTES:
        raise command_reads.too_large(size)
    return result


def _bytes(result: dict) -> int:
    return len(json.dumps(result, ensure_ascii=False).encode())


def _explained(error: ValidationError) -> str:
    found = error.errors(include_input=False, include_url=False)[:5]
    return "; ".join(f"{'.'.join(map(str, one['loc'])) or 'input'}: {one['msg']}" for one in found)


def _failed(error: CallFailed) -> wire.Failed:
    message = error.message[: wire.MESSAGE_CHARACTERS]
    return wire.Failed(error=wire.CallError(code=error.code, message=message, changed=error.changed))

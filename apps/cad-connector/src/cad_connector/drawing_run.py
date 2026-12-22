import logging
from collections.abc import Sequence
from dataclasses import dataclass, is_dataclass
from functools import partial
from hashlib import sha256
from typing import Any

from cad_connector.archicad_port import ConnectionLost, NoAnswer, WrongMoment, canonical, waiting_for_the_person
from cad_connector.change_run import DRIFTED
from cad_connector.change_stages import OUTCOME_UNKNOWN, Remaining
from cad_connector.command_policy import command_policy
from cad_connector.command_reads import reviewed_schema
from cad_connector.drawing_dimensions import PlacedDimensions, RewrittenDimensions
from cad_connector.drawing_labels import PlacedLabels, RewrittenLabels
from cad_connector.drawing_layouts import RenamedLayouts
from cad_connector.drawing_parts import DrawingChange, Measured, Sent, StoryCall, given_params
from cad_connector.instances import BeforeWriting, Instance
from cad_connector.phases import phase
from cad_connector.visible_story import StoryView, story_view
from cad_connector.wire import ApplyInput, CallFailed, ChangeInput, ChangeRow

log = logging.getLogger(__name__)
CHANGES = {
    one.command: one for one in (RewrittenLabels, PlacedLabels, RewrittenDimensions, PlacedDimensions, RenamedLayouts)
}
SPARE_SECONDS = 5.0
NOT_TRIED = "Too little time was left, so this was not tried."
NO_FLOOR_PLAN = "Archicad did not open the floor plan, where this is drawn. Open it, then try again."


@dataclass(frozen=True)
class Preview:
    change: DrawingChange
    basis: str

    def as_result(self) -> dict:
        return {
            "basis": self.basis,
            "changes": _dumped(self.change.rows),
            "unchanged": self.change.unchanged,
            "rehearsed": False,
        }


def is_drawing_change(wanted: ChangeInput) -> bool:
    """Whether the change is one kind of drawing change that this module can foretell and read back in full."""
    commands = {one.command for one in wanted.steps}
    if len(commands) != 1 or wanted.properties or not commands <= CHANGES.keys():
        return False
    try:
        given_params(CHANGES[commands.pop()].given, wanted.steps)
    except CallFailed:
        return False
    return True


async def preview(instance: Instance, wanted: ChangeInput) -> Preview:
    command = wanted.steps[0].command
    command_policy().allowed(command, ("change",), instance.version)
    await reviewed_schema(instance, command)
    change = await CHANGES[command].plan(instance, wanted.steps)
    read = [
        instance.project_key,
        command,
        [vars(one) for one in change.calls],
        _dumped(change.rows),
        _plain(change.seen),
    ]
    return Preview(change, sha256(canonical(read).encode()).hexdigest())


async def apply(instance: Instance, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    return await instance.archicad.once_free(lambda: _applied(instance, wanted, remaining, before_writing))


async def _applied(instance: Instance, wanted: ApplyInput, remaining: Remaining, before_writing: BeforeWriting) -> dict:
    with phase("plan"):
        prepared = await preview(instance, wanted)
    if prepared.basis != wanted.basis:
        raise CallFailed("drift", DRIFTED)
    change = prepared.change
    if change.calls and remaining() < SPARE_SECONDS:
        raise CallFailed("timeout", "Too little time was left to run the change. Nothing was written.")
    async with story_view(instance) as view:
        with phase("run"):
            sent = await _send_all(view, change, remaining, before_writing)
        if sent:
            instance.changed()
        with phase("read back"):
            result = _result(change, await _measured(instance, change, sent))
        view.may_stay = len(change.calls) == 1
    return result


async def _send_all(
    view: StoryView, change: DrawingChange, remaining: Remaining, before_writing: BeforeWriting
) -> list[Sent]:
    sent: list[Sent] = []
    for call in change.calls:
        if sent and remaining() < SPARE_SECONDS:
            sent.append(Sent(None, NOT_TRIED))
            continue
        await before_writing()
        if not sent:
            sent.append(await _send_shown(view, change, call, remaining))
            continue
        try:
            sent.append(await view.instance.archicad.once_free(partial(_send_shown, view, change, call, remaining)))
        except WrongMoment as error:
            sent.append(Sent(None, error.message))
    return sent


async def _send_shown(view: StoryView, change: DrawingChange, call: StoryCall, remaining: Remaining) -> Sent:
    if call.story is not None:
        await view.show(call.story)
    if change.needs_floor_plan and view.is_elsewhere:
        return Sent(None, NO_FLOOR_PLAN)
    with waiting_for_the_person(None):
        return await _send(view.instance, change, call, remaining)


async def _send(instance: Instance, change: DrawingChange, call: StoryCall, remaining: Remaining) -> Sent:
    try:
        answer = await instance.archicad.send(change.command, call.params, None, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", OUTCOME_UNKNOWN, "unknown") from error
    except ConnectionLost as error:
        raise CallFailed("unavailable", OUTCOME_UNKNOWN, "unknown") from error
    except WrongMoment:
        raise
    except CallFailed as error:
        if change.creates and error.code == "archicad":
            raise CallFailed("archicad", error.message, "unknown") from error
        return Sent(None, error.message)
    return Sent(dict(answer.content), None)


async def _measured(instance: Instance, change: DrawingChange, sent: Sequence[Sent]) -> Measured | None:
    if not sent:
        return Measured()
    try:
        measured = await change.measure(instance, sent)
    except (CallFailed, NoAnswer):
        log.warning("The drawing change ran, but it could not be read back.")
        return None
    if measured.nothing_happened:
        raise CallFailed("archicad", f"Nothing was changed. {measured.missed[0].message}")
    return measured


def _result(change: DrawingChange, measured: Measured | None) -> dict:
    found = measured or Measured(rows=change.rows)
    unverified = len(found.rows) if measured is None else len(found.missed)
    return {
        "changes": _dumped(found.rows),
        "verified": len(found.rows) - unverified,
        "unverified": unverified,
        "undoName": (change.undo_step or "") if len(change.calls) == 1 else "",
        "rehearsed": False,
        "missed": [one.as_result() for one in found.missed],
        "alsoChanged": _dumped(found.also_changed),
        "inverse": found.inverse,
    }


def _dumped(rows: Sequence[ChangeRow]) -> list[dict]:
    return [one.model_dump(by_alias=True) for one in rows]


def _plain(seen: Any) -> Any:
    if isinstance(seen, dict):
        return {key: _plain(value) for key, value in seen.items()}
    return vars(seen) if is_dataclass(seen) else seen

import asyncio
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass, field

from cad_connector.command_policy import command_policy
from cad_connector.instances import Instance
from cad_connector.product import PRODUCT_NAME
from cad_connector.wire import CallFailed

UNDO, REDO, EXECUTE = "menu_769", "menu_770", "app_execute_commands"
NO_STEP_IS_CALLED = "?"
LIVE_TEXT = re.compile(
    rf"^The command's menu text is '(?P<text>.*)' now, not '{re.escape(NO_STEP_IS_CALLED)}'\.$", re.S
)
LOOK_SECONDS, LOOKS = 0.05, 60


def undo_name(title: str) -> str:
    return f"{PRODUCT_NAME}: {title} · {time.strftime('%H:%M:%S')}"


def title_in(name: str) -> str:
    return name.removeprefix(f"{PRODUCT_NAME}: ").rpartition(" · ")[0]


async def menu_text(instance: Instance, command: str = UNDO) -> str | None:
    """The step Archicad would undo or redo, as its menu says it. Asked with a name no step has, so nothing runs."""
    try:
        await instance.archicad.call(command, {"text": NO_STEP_IS_CALLED})
    except CallFailed as error:
        return found["text"] if (found := LIVE_TEXT.match(error.message)) else None
    return None


@dataclass
class History:
    """The steps one change leaves on Archicad's undo list, whatever Archicad calls them, and the step below them."""

    instance: Instance
    name: str
    below: str
    top: str
    steps: list[str] = field(default_factory=list)
    restores: bool = True

    @classmethod
    async def watched(cls, instance: Instance, name: str, steps: Sequence[str] = ()) -> "History":
        top = await menu_text(instance) or ""
        return cls(instance, name, top, top, [*steps])

    @classmethod
    async def begun(cls, instance: Instance, name: str) -> "History":
        """Two changes of one title in one second would share a name, and the second look as if it left no step."""
        history = await cls.watched(instance, name)
        while history.name in history.top:
            history.name += "+"
        return history

    async def after(self, command: str | None = None, refused: bool = False) -> None:
        now = await menu_text(self.instance) or ""
        known = command is None or command_policy().commands[command].undo == "restores"
        same_again = command is not None and known and not refused
        if now and (now != self.top or same_again):
            self.steps.append(now)
            self.restores = self.restores and known
        self.top = now


async def undo_steps(instance: Instance, steps: Sequence[str]) -> Sequence[str]:
    """Undoes them from the last to the first while the menu names them so, and gives the ones it undid."""
    for at in reversed(range(len(steps))):
        try:
            await instance.archicad.call(UNDO, {"text": steps[at]})
        except CallFailed as error:
            if error.code != "archicad":
                raise
            return steps[at + 1 :]
        if at == 0 or steps[at - 1] != steps[at]:
            await _until(instance, steps[at], shown=False)
    return steps


async def redo_steps(instance: Instance, steps: Sequence[str], next_before: str) -> None:
    for _ in steps:
        await instance.archicad.call(REDO, {})
    await _until(instance, next_before, REDO)


async def _until(instance: Instance, text: str, command: str = UNDO, shown: bool = True) -> None:
    for _ in range(LOOKS):
        if (await menu_text(instance, command) == text) == shown:
            return
        await asyncio.sleep(LOOK_SECONDS)

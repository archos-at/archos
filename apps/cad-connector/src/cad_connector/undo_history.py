import asyncio
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass, field

from cad_connector.command_policy import command_policy
from cad_connector.instances import Instance
from cad_connector.product import PRODUCT_NAME
from cad_connector.wire import CallFailed

UNDO, EXECUTE = "menu_769", "app_execute_commands"
NO_STEP_IS_CALLED = "?"
LIVE_TEXT = re.compile(
    rf"^The command's menu text is '(?P<text>.*)' now, not '{re.escape(NO_STEP_IS_CALLED)}'\.$", re.S
)
WORD = re.compile(r"[A-Z][a-z]+")
LOOK_SECONDS, LOOKS = 0.05, 60
CAN_BE_MARKED = {
    "types": ["Wall", "Slab", "Column", "Beam", "Roof", "Mesh", "Object"],
    "filters": ["IsEditable", "HasAccessRight"],
    "limit": 1,
}


def undo_name(title: str) -> str:
    return f"{PRODUCT_NAME}: {title} · {time.strftime('%H:%M:%S')}"


async def top_step(instance: Instance) -> str | None:
    """What Archicad's undo would take back, as its menu says it. Asked with a name no step has, so nothing runs."""
    try:
        await instance.archicad.call(UNDO, {"text": NO_STEP_IS_CALLED})
    except CallFailed as error:
        return found["text"] if (found := LIVE_TEXT.match(error.message)) else None
    return None


@dataclass
class History:
    instance: Instance
    name: str
    top: str | None
    steps: list[str] = field(default_factory=list)
    is_ours: bool = True

    @classmethod
    async def watched(cls, instance: Instance, name: str, steps: Sequence[str] = ()) -> "History":
        top = await top_step(instance)
        return cls(instance, name, top, [*steps], is_ours=not steps or top == steps[-1])

    async def before_the_next(self) -> None:
        if await top_step(self.instance) != self.top:
            self.is_ours = False

    async def after(self, command: str | None = None, refused: bool = False) -> None:
        """Looks what a batch of our name left on the list, or a command that ran alone, which Archicad names itself."""
        now = await top_step(self.instance) or ""
        ran = command_policy().commands[command] if command else None
        fits = bool(_words(ran.title) & _words(now)) if ran else self.name in now
        another = ran is not None and ran.undo == "restores"
        if now != self.top or another:
            self.is_ours = self.is_ours and fits and (now != self.top or (bool(self.steps) and not refused))
            self.steps.append(now)
        self.top = now

    async def proven_steps(self) -> list[str]:
        if self.steps and self.name not in self.steps[-1]:
            await self.before_the_next()
            if self.is_ours:
                await self._sign()
        return self.steps if self.is_ours and self.steps and self.name in self.steps[-1] else []

    async def _sign(self) -> None:
        """One more step of our name that moves an element by nothing: a name Archicad gives could be anybody's step."""
        found = await self.instance.archicad.call("elements_get_elements_by_criteria", CAN_BE_MARKED)
        items = [{"elementId": one["elementId"], "moveVector": {"x": 0, "y": 0, "z": 0}} for one in found["elements"]]
        if items:
            command = {"command": "MoveElements", "parameters": {"elementsWithMoveVectors": items}}
            await self.instance.archicad.call(EXECUTE, {"commands": [command], "undoName": self.name})
            await self.after()


def _words(name: str) -> set[str]:
    return set(WORD.findall(name))


async def undo_steps(instance: Instance, steps: Sequence[str]) -> bool:
    for step in reversed(steps):
        if await top_step(instance) != step:
            return False
        await instance.archicad.call(UNDO, {"text": step})
        for _ in range(LOOKS):
            if await top_step(instance) != step:
                break
            await asyncio.sleep(LOOK_SECONDS)
    return True

from __future__ import annotations

import contextvars
import time
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from functools import cache
from typing import Any
from typing import Literal
from typing import Protocol

from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from pydantic import BaseModel
from pydantic import ConfigDict

from agent.common.door_operations import WRITES
from agent.common.merged_routes import route_of
from agent.common.message_utils import STEER_KEY
from agent.common.tool_calls import tool_basename
from agent.common.tool_declaration import declared_tools
from agent.common.wire_v2 import FocusRegion

MAX_STEERS_PER_TURN = 5


@cache
def write_tool_basenames() -> frozenset[str]:
    return frozenset(
        tool.name
        for declaration in declared_tools()
        for tool in (declaration.members or (declaration,))
        if tool.writes_project_state
    )


HELD_FOR_STEER = (
    "Not executed: The person has added something since you chose this call. "
    "Read the addition and decide again; make the call again only if it still fits afterwards. "
    "If no addition follows, the person took it back: make the call again."
)


DOOR_CALL = "call_operation"

_HELD_OPERATIONS: set[str] = set()


def hold_for_steer(*operations: str) -> None:
    _HELD_OPERATIONS.update(operations)


def _door_operation(call: Any) -> str:
    args = call.get("args") if isinstance(call, dict) else getattr(call, "args", None)
    return route_of(str(args.get("name") or ""), args.get("input")) if isinstance(args, dict) else ""


def is_write_call(call: Any) -> bool:
    name = call.get("name") if isinstance(call, dict) else getattr(call, "name", None)
    if not name:
        return False
    base = tool_basename(str(name))
    if base in write_tool_basenames():
        return True
    return base == DOOR_CALL and _door_operation(call) in {*_HELD_OPERATIONS, *WRITES}


@dataclass(frozen=True)
class SteerNote:
    steer_id: str
    text: str
    author: str | None = None
    focus_region: FocusRegion | None = None
    received_at: float = field(default_factory=time.monotonic)
    subagent_run_id: str | None = None


Offered = Literal["received", "duplicate", "limit"]
Withdrawn = Literal["withdrawn", "duplicate", "read"]


def _read_by(note: SteerNote, subagent: str | None) -> bool:
    """A subagent reads what was written to it; the chat's own agent, which waits for them, reads what they left."""
    return subagent is None or note.subagent_run_id == subagent


class SteerInbox:
    def __init__(self, *, limit: int = MAX_STEERS_PER_TURN) -> None:
        self.limit = limit
        self._pending: list[SteerNote] = []
        self._seen: set[str] = set()
        self._withdrawn: set[str] = set()
        self.applied: list[SteerNote] = []

    def offer(self, note: SteerNote) -> Offered:
        if note.steer_id in self._seen:
            return "duplicate"
        if self.received >= self.limit:
            return "limit"
        self._seen.add(note.steer_id)
        self._pending.append(note)
        return "received"

    def withdraw(self, steer_id: str) -> Withdrawn:
        if steer_id in self._withdrawn:
            return "duplicate"
        if any(note.steer_id == steer_id for note in self.applied):
            return "read"
        self._pending = [note for note in self._pending if note.steer_id != steer_id]
        self._seen.add(steer_id)
        self._withdrawn.add(steer_id)
        return "withdrawn"

    def has_pending(self, subagent: str | None = None) -> bool:
        return any(_read_by(note, subagent) for note in self._pending)

    def take(self, subagent: str | None = None) -> list[SteerNote]:
        taken = [note for note in self._pending if _read_by(note, subagent)]
        self._pending = [note for note in self._pending if note not in taken]
        self.applied.extend(taken)
        return taken

    @property
    def received(self) -> int:
        return len(self._seen - self._withdrawn)


_INBOX: contextvars.ContextVar[SteerInbox | None] = contextvars.ContextVar("steer_inbox", default=None)


def bind_steer_inbox(inbox: SteerInbox | None) -> contextvars.Token[SteerInbox | None]:
    return _INBOX.set(inbox)


def unbind_steer_inbox(token: contextvars.Token[SteerInbox | None]) -> None:
    _INBOX.reset(token)


def current_steer_inbox() -> SteerInbox | None:
    return _INBOX.get()


class AppliedSteer(BaseModel):
    model_config = ConfigDict(frozen=True)

    steer_id: str
    content: str
    at: int
    round: int


def _region_line(region: FocusRegion) -> str:
    return (
        f"[Region: p. {region.page}, x {region.x:.2f}–{region.x + region.w:.2f}, "
        f"y {region.y:.2f}–{region.y + region.h:.2f}]"
    )


def steer_text(note: SteerNote, *, asker: str | None = None) -> str:
    lines = [note.text.strip()]
    if note.focus_region is not None:
        lines.append(_region_line(note.focus_region))
    if note.author and asker and note.author != asker:
        lines.append(f"— {note.author}")
    return "\n".join(lines)


class SteerTransport(Protocol):
    name: str

    def deliver(self, notes: Sequence[SteerNote], *, round_index: int, asker: str | None) -> list[BaseMessage]: ...


class ThreadAppendTransport:
    name = "thread_append"

    def deliver(self, notes: Sequence[SteerNote], *, round_index: int, asker: str | None) -> list[BaseMessage]:
        return [
            HumanMessage(
                content=steer_text(note, asker=asker),
                id=f"steer-{note.steer_id}",
                additional_kwargs={
                    STEER_KEY: {"steer_id": note.steer_id, "round": round_index, "author": note.author},
                },
            )
            for note in notes
        ]

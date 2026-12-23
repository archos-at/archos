from __future__ import annotations

import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from contextvars import Token
from typing import Any
from typing import Literal
from uuid import UUID
from uuid import uuid4

from langchain_core.callbacks import AsyncCallbackHandler

from agent.common import turn_status
from agent.common.door_operations import as_handled
from agent.common.estate_paths import UNSEEN_FILE_MOUNTS
from agent.common.settled_row import SettledRow
from agent.common.settled_row import note_settled
from agent.common.tool_calls import FILESYSTEM_READ_TOOLS
from agent.common.tool_calls import tool_basename
from agent.common.turn_status import clip
from agent.common.turn_status import current_retrieval_round
from agent.common.turn_status import current_subagent
from agent.common.wire_action import ActionCounts
from agent.common.wire_action import ActionVerb
from agent.common.wire_steps import ActionStep
from agent.common.wire_steps import ToolStep

logger = logging.getLogger(__name__)

ACTION_STEP_PREFIX = "action:"


_action_call: ContextVar[str | None] = ContextVar("action_call", default=None)

_settled_rows: ContextVar[list[dict[str, Any]] | None] = ContextVar("settled_rows", default=None)


@contextmanager
def capturing_settled_rows() -> Iterator[list[dict[str, Any]]]:
    rows: list[dict[str, Any]] = []
    token = _settled_rows.set(rows)
    try:
        yield rows
    finally:
        _settled_rows.reset(token)


def current_action_call() -> str | None:
    return _action_call.get()


class ActionRow:
    def __init__(self, verb: ActionVerb, **fields: Any) -> None:
        self.call_id = uuid4().hex[:16]
        self._id = f"{ACTION_STEP_PREFIX}{self.call_id}"
        self._started = time.monotonic()
        self._fields: dict[str, Any] = {
            "verb": verb,
            "call_id": self.call_id,
            "round": current_retrieval_round(),
            **_clip_action(fields),
        }
        self._token: Token[str | None] | None = _action_call.set(self.call_id)
        self._done = False
        self._emit(started=True)

    def finish(
        self,
        status: Literal["ok", "empty", "error"] = "ok",
        *,
        counts: dict[str, int | None] | None = None,
        **fields: Any,
    ) -> None:
        if self._done:
            return
        self._done = True
        self._release_call()
        if "mount" in fields:
            self._fields.pop("mount", None)
            self._fields.pop("target", None)
        if "target" in fields:
            self._fields.pop("title", None)
        self._fields.update(_clip_action(fields))
        self._fields["status"] = status
        self._fields["elapsed_ms"] = max(0, round((time.monotonic() - self._started) * 1000))
        kept = {k: v for k, v in (counts or {}).items() if v is not None}
        if kept:
            self._fields["counts"] = kept
        settled = _settled_rows.get()
        if settled is not None:
            settled.append(dict(self._fields))
        note_settled(SettledRow(status, self._fields.get("failure")))
        self._emit(started=False)

    def _release_call(self) -> None:
        token, self._token = self._token, None
        if token is None:
            return
        try:
            _action_call.reset(token)
        except ValueError:
            pass

    def _emit(self, *, started: bool) -> None:
        try:
            fields = _with_title(dict(self._fields))
            counts = fields.pop("counts", None)
            step = ActionStep(id=self._id, counts=ActionCounts(**counts) if counts else None, **fields)
        except ValueError:
            logger.warning("An action row did not validate (%s)", self._fields.get("verb"), exc_info=True)
            return
        turn_status.emit_step(step, started=started)


_ACTION_CLIPS = {"query": 160, "target": 300, "title": 300, "pages": 40, "shelf": 40, "connector_tool": 200}


_TITLED_VERBS = frozenset({"read", "look", "measure", "model"})


def _with_title(fields: dict[str, Any]) -> dict[str, Any]:
    from agent.common.tool_calls import document_title

    target = fields.get("target")
    if fields.get("title") or fields.get("mount") or fields.get("verb") not in _TITLED_VERBS or not target:
        return fields
    title = document_title(str(target))
    return {**fields, "title": clip(title, _ACTION_CLIPS["title"])} if title else fields


def _is_raw_id(name: str) -> bool:
    try:
        UUID(name.strip())
    except ValueError:
        return False
    return True


def _clip_action(fields: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in fields.items():
        if value is None or value == "" or (key == "target" and _is_raw_id(str(value))):
            continue
        limit = _ACTION_CLIPS.get(key)
        out[key] = clip(str(value), limit) if limit else value
    return out


LITERAL_SEARCH_SLOT = "literal-search"


_literal_for_the_door: ContextVar[list[str] | None] = ContextVar("literal_for_the_door", default=None)


@contextmanager
def recording_literal_searches() -> Iterator[list[str]]:
    modes: list[str] = []
    token = _literal_for_the_door.set(modes)
    try:
        yield modes
    finally:
        _literal_for_the_door.reset(token)


def emit_literal_search(mode: str) -> None:
    recorded = _literal_for_the_door.get()
    if recorded is not None:
        recorded.append(mode)
    turn_status.emit_technical(f"{LITERAL_SEARCH_SLOT}:{uuid4().hex[:12]}", match=mode)


def is_literal_search(step: Any) -> bool:
    slot = getattr(step, "slot", None)
    return (
        getattr(step, "kind", None) == "status" and isinstance(slot, str) and slot.startswith(f"{LITERAL_SEARCH_SLOT}:")
    )


class ToolStepCallback(AsyncCallbackHandler):
    def __init__(self) -> None:
        self._running: dict[UUID, tuple[str, str | None, str | None]] = {}

    async def on_tool_start(self, serialized: dict[str, Any], input_str: str, *, run_id: UUID, **kwargs: Any) -> None:
        tool, inputs = _stepped_tool(str(serialized.get("name") or kwargs.get("name") or ""), kwargs.get("inputs"))
        mount = _tool_mount(tool, inputs)
        if mount in UNSEEN_FILE_MOUNTS:
            return
        subagent = _tool_subagent(kwargs.get("tool_call_id"))
        self._running[run_id] = (tool, mount, subagent)
        turn_status.emit_step(
            ToolStep(id=f"tool:{run_id}", tool=tool, mount=mount), started=True, subagent_run_id=subagent
        )

    async def on_tool_end(self, output: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._finish(run_id, "ok")

    async def on_tool_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._finish(run_id, "error")

    def _finish(self, run_id: UUID, status: Literal["ok", "error"]) -> None:
        running = self._running.pop(run_id, None)
        if running is not None:
            tool, mount, subagent = running
            turn_status.emit_step(
                ToolStep(id=f"tool:{run_id}", tool=tool, status=status, mount=mount), subagent_run_id=subagent
            )


def _tool_subagent(tool_call_id: Any) -> str | None:
    frame = current_subagent()
    if frame is None:
        return None
    if frame.tool_call_id is not None and isinstance(tool_call_id, str) and tool_call_id[:128] == frame.tool_call_id:
        return frame.parent_run_id
    return frame.run_id


def _stepped_tool(name: str, inputs: Any) -> tuple[str, Any]:
    tool = tool_basename(name) or "tool"
    handled = as_handled({"name": tool, "args": inputs})
    verb = tool_basename(str(handled.get("name") or ""))
    return (verb, handled.get("args")) if verb in FILESYSTEM_READ_TOOLS else (tool, inputs)


def _tool_mount(tool: str, inputs: Any) -> str | None:
    from agent.common.estate_paths import WRITE_TOOLS
    from agent.common.estate_paths import call_mount

    if tool not in FILESYSTEM_READ_TOOLS and tool not in WRITE_TOOLS:
        return None
    return call_mount(tool, inputs if isinstance(inputs, dict) else None)

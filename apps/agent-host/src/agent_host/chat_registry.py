from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import time
from typing import Any

from fastapi import WebSocket
from pydantic import ValidationError
from starlette.websockets import WebSocketDisconnect

from agent.common.wire_turn_control import ShownAnswer
from agent.common.wire_v2 import CLIENT_MESSAGE
from agent.common.wire_v2 import CancelTurn
from agent.common.wire_v2 import StageBody
from agent.common.wire_v2 import StageValue
from agent.common.wire_v2 import Steer
from agent.common.wire_v2 import WithdrawSteer
from agent_host.after_terminal_writes import DRAIN_AFTER_TERMINAL_SECONDS
from agent_host.after_terminal_writes import drain_after_terminal
from agent_host.after_terminal_writes import drain_cancel_grace
from agent_host.chat_fencing import ConversationFencing
from agent_host.chat_fencing import chat_affinity_enabled
from agent_host.chat_loops import _restart
from agent_host.chat_loops import _stop
from agent_host.chat_loops import _supervise
from agent_host.chat_turn import RunningTurn
from agent_host.chat_wire import TurnWire
from agent_host.conversation_bus import CANCEL
from agent_host.conversation_bus import FRAME
from agent_host.conversation_bus import STEER
from agent_host.conversation_bus import SUPERSEDE
from agent_host.conversation_bus import WITHDRAW_STEER
from agent_host.conversation_bus import BusUnavailable
from agent_host.conversation_bus import ConversationBus
from agent_host.conversation_bus import Envelope
from agent_host.conversation_bus import get_bus
from agent_host.conversation_bus import is_multi_replica_bus
from agent_host.late_answers import late_answers

logger = logging.getLogger(__name__)

STAGE_WIRE_TTL_S = 600.0

DRAIN_SECONDS = float(os.getenv("CHAT_DRAIN_SECONDS", "2700") or "2700")

BUS_READY_TIMEOUT_S = 1.0

# A window that takes no bytes (a sleeping laptop) may hold the answer up this long, once; it attaches again itself.
WINDOW_WRITE_TIMEOUT_S = 5.0


class _Outlet:
    def __init__(self, socket: WebSocket, subject: str | None, *, holding: bool = False) -> None:
        self.socket = socket
        self.subject = subject
        self.held: list[dict[str, Any]] | None = [] if holding else None

    async def deliver(self, frame: dict[str, Any]) -> bool:
        if self.held is not None:
            self.held.append(frame)
            return True
        return await _write(self.socket, frame)


async def _write(socket: WebSocket, frame: dict[str, Any]) -> bool:
    try:
        async with asyncio.timeout(WINDOW_WRITE_TIMEOUT_S):
            await socket.send_json(frame)
    except RuntimeError, OSError, WebSocketDisconnect:
        logger.debug("Socket write failed; the frame stays in the conversation stream", exc_info=True)
        return False
    return True


class ChatRegistry(ConversationFencing):
    def __init__(self, bus: ConversationBus | None = None) -> None:
        super().__init__()
        self._bus = bus
        self._outlets: dict[str, dict[WebSocket, _Outlet]] = {}
        self._turns: dict[str, RunningTurn] = {}
        self._finished: dict[tuple[str, str], tuple[TurnWire, float]] = {}
        self._relays: dict[str, asyncio.Task[None]] = {}
        self._relay_ready: dict[str, asyncio.Event] = {}
        self._inputs: dict[str, asyncio.Task[None]] = {}

    def bus(self) -> ConversationBus:
        return self._bus or get_bus()

    def set_socket(
        self, conversation_id: str, socket: WebSocket, subject: str | None, *, holding: bool = False
    ) -> _Outlet:
        """Another person's window takes the place of the open ones: access to a chat is checked on connect only."""
        known = self._outlets.get(conversation_id, {})
        windows = self._outlets[conversation_id] = {
            window: outlet for window, outlet in known.items() if outlet.subject == subject
        }
        current = windows.get(socket)
        if current is not None and not holding:
            return current
        outlet = windows[socket] = _Outlet(socket, subject, holding=holding)
        if is_multi_replica_bus() and conversation_id not in self._relays:
            ready = self._relay_ready[conversation_id] = asyncio.Event()
            relay = _supervise("relay", conversation_id, lambda: self._relay(conversation_id, ready))
            _restart(self._relays, conversation_id, relay)
        return outlet

    def clear_socket(self, conversation_id: str | None, socket: WebSocket) -> None:
        windows = self._outlets.get(conversation_id or "")
        if windows is None or windows.pop(socket, None) is None or windows:
            return
        del self._outlets[conversation_id]
        self._relay_ready.pop(conversation_id, None)
        _stop(self._relays, conversation_id)

    async def _deliver(self, conversation_id: str, frame: dict[str, Any]) -> bool:
        outlets = list(self._outlets.get(conversation_id, {}).values())
        delivered = await asyncio.gather(*(outlet.deliver(frame) for outlet in outlets))
        for outlet, arrived in zip(outlets, delivered, strict=True):
            if not arrived:
                self.clear_socket(conversation_id, outlet.socket)
        return any(delivered)

    async def publish(self, conversation_id: str, frame: dict[str, Any]) -> bool:
        try:
            await self.bus().publish_frame(conversation_id, frame)
        except BusUnavailable:
            logger.debug("Bus publish skipped for conversation %s", conversation_id, exc_info=True)
        return await self._deliver(conversation_id, frame)

    async def attach(
        self, conversation_id: str, socket: WebSocket, subject: str | None, turn_id: str, after_seq: int
    ) -> bool:
        outlet = self.set_socket(conversation_id, socket, subject, holding=True)
        wire = self.wire(conversation_id, turn_id)
        frames = wire.replay() if wire is not None else await self._replay_from_bus(conversation_id, turn_id)
        last = after_seq
        for frame in (frame for frame in frames if frame["seq"] > after_seq):
            if not await _write(socket, frame):
                self.clear_socket(conversation_id, socket)
                return True
            last = frame["seq"]
        await _flush(outlet, turn_id, last)
        return bool(frames) or wire is not None

    async def _replay_from_bus(self, conversation_id: str, turn_id: str) -> list[dict[str, Any]]:
        ready = self._relay_ready.get(conversation_id)
        if ready is not None:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(ready.wait(), timeout=BUS_READY_TIMEOUT_S)
        try:
            return await self.bus().replay_turn(conversation_id, turn_id)
        except BusUnavailable:
            logger.warning("Could not replay turn %s of conversation %s from the bus", turn_id, conversation_id)
            return []

    async def _relay(self, conversation_id: str, ready: asyncio.Event) -> None:
        try:
            async for envelope in self.bus().subscribe_frames(conversation_id, ready):
                await self._deliver_relayed(conversation_id, envelope)
        finally:
            ready.clear()  # until the restarted loop subscribes again

    async def _deliver_relayed(self, conversation_id: str, envelope: Envelope) -> None:
        if envelope.type == FRAME:
            await self._deliver(conversation_id, envelope.payload)

    def running(self, conversation_id: str, turn_id: str | None = None) -> RunningTurn | None:
        turn = self._registered(conversation_id, turn_id)
        return None if turn is None or turn.wire.closed_to_input else turn

    def _registered(self, conversation_id: str, turn_id: str | None = None) -> RunningTurn | None:
        turn = self._turns.get(conversation_id)
        if turn is None or (turn_id is not None and turn.wire.turn_id != turn_id):
            return None
        return turn

    async def claim_turn(self, conversation_id: str, turn_id: str) -> bool:
        if self._registered(conversation_id, turn_id) is not None:
            return False
        try:
            return await self.bus().claim_turn(conversation_id, turn_id)
        except BusUnavailable:
            logger.warning("Turn %s runs unclaimed: the bus is down", turn_id)
            return True

    def _running_elsewhere_than(self, conversation_id: str, turn_id: str) -> bool:
        turn = self._turns.get(conversation_id)
        return (
            turn is not None
            and turn.wire.turn_id != turn_id
            and not turn.wire.closed_to_input
            and (turn.task is None or not turn.task.done())
        )

    async def busy(self, conversation_id: str, turn_id: str) -> bool:
        if self._running_elsewhere_than(conversation_id, turn_id):
            return True
        if not is_multi_replica_bus():
            return False
        try:
            holder = await self.bus().running_holder(conversation_id)
        except BusUnavailable:
            return not chat_affinity_enabled()
        return holder is not None and holder.turn_id != turn_id

    async def release_claim(self, conversation_id: str, turn_id: str) -> None:
        with contextlib.suppress(BusUnavailable):
            await self.bus().release_turn(conversation_id, turn_id)

    async def drain(self, timeout: float) -> int:
        running = [turn.task for turn in list(self._turns.values()) if turn.task is not None and not turn.task.done()]
        pending: set[asyncio.Task[None]] = set()
        if running:
            logger.info("Draining %d chat turn(s), up to %.0fs", len(running), timeout)
            _, pending = await asyncio.wait(running, timeout=timeout)
        for turn in list(self._turns.values()):
            if turn.task in pending:
                turn.interrupt()
        if pending:
            logger.warning("Cancelling %d chat turn(s) still running after the drain", len(pending))
            await asyncio.wait(pending, timeout=drain_cancel_grace())
        await asyncio.gather(drain_after_terminal(), late_answers().drain(DRAIN_AFTER_TERMINAL_SECONDS))
        return len(pending)

    def _supersede_local(self, conversation_id: str, newer_turn_id: str) -> None:
        stale = self.running(conversation_id)
        if stale is None or stale.wire.turn_id == newer_turn_id or stale.task is None or stale.task.done():
            return
        logger.info("Superseding turn %s in conversation %s", stale.wire.turn_id, conversation_id)
        stale.stop()

    def start_turn(self, turn: RunningTurn) -> None:
        conversation_id = turn.wire.conversation_id
        self._supersede_local(conversation_id, turn.wire.turn_id)
        self._turns[conversation_id] = turn
        if is_multi_replica_bus():
            owner_input = _supervise("owner input", conversation_id, lambda: self._owner_input(conversation_id))
            _restart(self._inputs, conversation_id, owner_input)

    def finish_turn(self, turn: RunningTurn) -> None:
        conversation_id = turn.wire.conversation_id
        if self._turns.get(conversation_id) is turn:
            del self._turns[conversation_id]
            _stop(self._inputs, conversation_id)
        now = time.monotonic()
        self._finished = {key: entry for key, entry in self._finished.items() if entry[1] > now}
        self._finished[(conversation_id, turn.wire.turn_id)] = (turn.wire, now + STAGE_WIRE_TTL_S)

    def wire(self, conversation_id: str, turn_id: str) -> TurnWire | None:
        turn = self._registered(conversation_id, turn_id)
        if turn is not None:
            return turn.wire
        wire, expires = self._finished.get((conversation_id, turn_id), (None, 0.0))
        return wire if expires > time.monotonic() else None

    async def send_stage(self, conversation_id: str, turn_id: str, value: StageValue) -> bool:
        wire = self.wire(conversation_id, turn_id)
        if wire is None:
            return False
        return await wire.send(StageBody(value=value))

    async def _owner_input(self, conversation_id: str) -> None:
        async for envelope in self.bus().subscribe_input(conversation_id):
            if envelope.type in (STEER, WITHDRAW_STEER, CANCEL):
                await self._take_relayed(envelope.payload)
            elif envelope.type == SUPERSEDE and envelope.origin != self.bus().replica_id:
                self._supersede_local(conversation_id, str((envelope.payload or {}).get("turn_id")))

    async def _take_relayed(self, payload: dict[str, Any]) -> None:
        try:
            message = CLIENT_MESSAGE.validate_python(payload["message"])
        except ValidationError, KeyError:
            logger.warning("Dropping a malformed relayed message", exc_info=True)
            return
        if not isinstance(message, Steer | WithdrawSteer | CancelTurn):
            return
        turn = self.running(message.conversation_id, message.turn_id)
        if turn is None:
            return
        subject, internal = payload.get("subject"), bool(payload.get("internal"))
        if isinstance(message, CancelTurn):
            refusal = turn.take_cancel(message, subject=subject, internal=internal, shown=_relayed_shown(payload))
        elif isinstance(message, WithdrawSteer):
            refusal = await turn.withdraw_steer(message, subject=subject, internal=internal)
        else:
            author = payload.get("author") if isinstance(payload.get("author"), str) else None
            refusal = await turn.steer(message, subject=subject, internal=internal, author=author)
        if refusal is not None:
            logger.warning("Refused a relayed %s for turn %s: %s", message.type, message.turn_id, refusal)


def _relayed_shown(payload: dict[str, Any]) -> ShownAnswer | None:
    try:
        return ShownAnswer.model_validate(payload["shown"]) if payload.get("shown") is not None else None
    except ValidationError:
        logger.warning("Dropping a malformed shown position from a relayed Stop", exc_info=True)
        return None


async def _flush(outlet: _Outlet, turn_id: str, last: int) -> None:
    while outlet.held:
        frame = outlet.held.pop(0)
        if frame.get("turn_id") != turn_id or frame["seq"] > last:
            await _write(outlet.socket, frame)
    outlet.held = None


_registry = ChatRegistry()


async def drain_chat_turns(timeout: float | None = None) -> int:
    return await _registry.drain(DRAIN_SECONDS if timeout is None else timeout)


async def send_stage(conversation_id: str, turn_id: str, value: StageValue) -> bool:
    return await _registry.send_stage(conversation_id, turn_id, value)

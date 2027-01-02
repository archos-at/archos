from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import time
from collections.abc import AsyncIterator
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from datetime import UTC
from datetime import datetime
from typing import Any

from agent.common import files_grant
from agent.common import turn_clock
from agent.common.bff_http import SignedEnvelope
from agent.common.licensed_text import LICENSED_TRACE_TAG
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.subagent_runs import SubagentRuns
from agent.common.wire_steer import SteerReceivedBody
from agent.common.wire_steer import SteerReceivedValue
from agent.common.wire_steer import SteerWithdrawnBody
from agent.common.wire_steer import SteerWithdrawnValue
from agent.common.wire_turn_control import ShownAnswer
from agent.common.wire_v2 import CancelTurn
from agent.common.wire_v2 import EventBody
from agent.common.wire_v2 import RunErrorBody
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import Steer
from agent.common.wire_v2 import TurnResult
from agent.common.wire_v2 import WithdrawSteer
from agent.common.write_fence import TurnFenced
from agent.common.write_fence import WriteFence
from agent.common.write_fence import check_write
from agent.core.deep.resume import Reply
from agent.observability import answer_finished
from agent.observability.turn_outcome import turn_tagged
from agent.turn.annotation_reply import ThreadReply
from agent.turn.annotation_reply import post_fallback_reply
from agent.turn.response import answer_message_id
from agent.turn.streaming import TurnTextFold
from agent_host.after_terminal_writes import in_background
from agent_host.chat_wire import TurnWire
from agent_host.internal_api import MessageWrite
from agent_host.internal_api import SaveOutcome
from agent_host.internal_api import post_internal_conversation_message
from agent_host.internal_api import post_internal_turn_outcome
from agent_host.internal_api import post_internal_turn_steps
from agent_host.late_answers import TurnSteps
from agent_host.late_answers import late_answers
from agent_host.socket_identity import may_act_for
from agent_host.turn_fence import TurnFence
from agent_host.turn_outcome_notice import turn_outcome_report
from agent_host.turn_record import turn_row_metadata

logger = logging.getLogger(__name__)

TURN_DEADLINE_SECONDS = float(os.getenv("CHAT_TURN_DEADLINE_SECONDS", "2700"))


async def persist_turn_result(
    *,
    conversation_id: str,
    organization_id: str | None,
    finished: RunFinishedBody,
    guard: WriteFence | None = None,
    turn_id: str | None = None,
    step_frames: Sequence[dict[str, Any]] = (),
    envelope: SignedEnvelope | None = None,
    finished_at: datetime | None = None,
) -> bool:
    finished_at = finished_at or datetime.now(UTC)
    metadata = turn_row_metadata(finished)
    if metadata is None and not finished.result.interrupted:
        return False
    try:
        check_write(guard)
    except TurnFenced:
        logger.warning("Turn %s lost its conversation: its outcome is not persisted", finished.result.message_id)
        return False
    if metadata is None:
        if turn_id:
            in_background(
                post_internal_turn_steps(conversation_id, organization_id, turn_id, step_frames, interrupted=True)
            )
        return False
    if turn_tagged(LICENSED_TRACE_TAG):  # read licensed text: the distiller takes no vote on it (E44, ADR-0164)
        metadata["licensed_text"] = True
    steps = TurnSteps(turn_id, step_frames) if turn_id and step_frames else None

    def keep_for_later(write: MessageWrite, outcome: SaveOutcome) -> None:
        late_answers().keep(write, steps, outcome)

    written = await post_internal_conversation_message(
        conversation_id=conversation_id,
        organization_id=organization_id,
        message_id=finished.result.message_id,
        role="assistant",
        text=finished.result.text,
        message_type="prompt" if finished.outcome == "awaiting_input" else "agent_response",
        metadata=metadata,
        created_at=finished_at.isoformat(),
        envelope=envelope,
        on_unsaved=keep_for_later if envelope is not None else None,
    )
    if written and turn_id and step_frames:  # the Herleitung, on the question; nothing waits on it (`turn_record`)
        in_background(post_internal_turn_steps(conversation_id, organization_id, turn_id, step_frames))
    return written


def _persist_once_out(
    wire: TurnWire,
    organization_id: str | None,
    finished: RunFinishedBody,
    out: asyncio.Event,
    guard: WriteFence | None = None,
    envelope: SignedEnvelope | None = None,
) -> asyncio.Task[bool]:
    finished_at = datetime.now(UTC)

    async def persist() -> bool:
        await out.wait()
        if wire.terminal is not finished:  # the wire dropped it: another terminal ended the turn
            return False
        return await persist_turn_result(
            conversation_id=wire.conversation_id,
            organization_id=organization_id,
            finished=finished,
            guard=guard,
            turn_id=wire.turn_id,
            step_frames=wire.step_frames(),
            envelope=envelope,
            finished_at=finished_at,
        )

    return in_background(persist())


async def _report_outcome(turn: RunningTurn, terminal: RunFinishedBody | RunErrorBody) -> None:
    report = turn_outcome_report(turn.wire.conversation_id, turn.wire.turn_id, terminal)
    if report is None:
        logger.info("Headless turn %s has an id no wake mints: its outcome is not reported", turn.wire.turn_id)
        return
    await post_internal_turn_outcome(**report)


async def _after_terminal(turn: RunningTurn) -> None:
    terminal = turn.wire.terminal
    if terminal is None:
        return
    try:
        if turn.persisting is not None:
            await asyncio.wait({turn.persisting})
        if isinstance(terminal, RunFinishedBody):
            await post_fallback_reply(
                turn.thread_reply, terminal, answer_message_id=turn.message_id, envelope=turn.envelope
            )
        if turn.headless:
            await _report_outcome(turn, terminal)
    except Exception:  # noqa: BLE001 - the answer is out; what follows it is best effort
        logger.warning("What follows the terminal of turn %s failed", turn.wire.turn_id, exc_info=True)


class TurnDeadlineExceeded(Exception): ...


class TurnDeadline:
    def __init__(self, seconds: float | None = None) -> None:
        self.seconds = TURN_DEADLINE_SECONDS if seconds is None else seconds

    @contextlib.asynccontextmanager
    async def running(self) -> AsyncIterator[None]:
        ends_at = time.time() + self.seconds if self.seconds > 0 else None
        with files_grant.run_until(ends_at), turn_clock.running(self.seconds):
            async with self._timed():
                yield

    @contextlib.asynccontextmanager
    async def _timed(self) -> AsyncIterator[None]:
        timeout = asyncio.timeout(self.seconds if self.seconds > 0 else None)
        try:
            async with timeout:
                yield
        except TimeoutError as exc:
            if not timeout.expired():
                raise  # the workflow's own
            raise TurnDeadlineExceeded(f"no result within the turn's {self.seconds:.0f}s") from exc


@dataclass
class RunningTurn:
    wire: TurnWire
    asker_subject: str | None
    organization_id: str | None = None
    task: asyncio.Task[None] | None = None
    fold: TurnTextFold = field(default_factory=TurnTextFold)
    shown: ShownAnswer | None = None
    deadline: TurnDeadline = field(default_factory=TurnDeadline)
    holds_marker: bool = False
    guard: TurnFence | None = None
    reasoning_effort: str | None = None
    inbox: SteerInbox = field(default_factory=SteerInbox)
    subagents: SubagentRuns = field(default_factory=SubagentRuns)
    headless: bool = False
    thread_reply: ThreadReply | None = None
    envelope: SignedEnvelope | None = None
    envelope_user_id: str | None = None
    persisting: asyncio.Task[Any] | None = None
    interrupted: bool = False
    origin: answer_finished.TurnOrigin = answer_finished.TYPED_IN_CHAT
    reply: Reply | None = None
    started_at: float = field(default_factory=time.monotonic)
    focus: answer_finished.Focus | None = None
    first_sign_at: float | None = field(default=None, init=False)
    _followed: bool = field(default=False, init=False, repr=False)

    def __post_init__(self) -> None:
        self.wire.on_stamp = self._stamped

    def _stamped(self, body: EventBody, seq: int) -> None:
        self.fold.add(body, seq)
        if self.first_sign_at is None and answer_finished.is_sign_of_work(body):
            self.first_sign_at = time.monotonic()

    @property
    def first_sign_ms(self) -> int | None:
        return None if self.first_sign_at is None else round((self.first_sign_at - self.started_at) * 1000)

    @property
    def message_id(self) -> str:
        return answer_message_id(self.wire.conversation_id, self.wire.turn_id)

    async def publish(self, body: EventBody) -> None:
        if isinstance(body, RunFinishedBody):
            await self.finish(body)
            return
        await self.wire.send(body)

    async def finish(self, finished: RunFinishedBody) -> None:
        if self.wire.finished:
            logger.warning("Turn %s already ended; a second terminal is dropped", self.wire.turn_id)
            return
        answer_out = asyncio.Event()
        persisting = _persist_once_out(self.wire, self.organization_id, finished, answer_out, self.guard, self.envelope)
        try:
            await self.wire.send(finished)
        finally:
            answer_out.set()
            if self.wire.terminal is finished:
                self.persisting = persisting

    def after_terminal(self) -> None:
        if self._followed or self.wire.terminal is None:
            return
        self._followed = True
        answer_finished.report_turn_finished(self)
        in_background(_after_terminal(self))

    async def steer(self, message: Steer, *, subject: str | None, internal: bool, author: str | None) -> str | None:
        if not may_act_for(self.asker_subject, subject, internal=internal):
            return "not_asker"
        if self.wire.finished:
            return "turn_not_found"
        note = SteerNote(
            steer_id=message.steer_id,
            text=message.text,
            author=author,
            focus_region=message.focus_region,
            subagent_run_id=message.subagent_run_id,
        )
        offered = self.inbox.offer(note)
        if offered == "limit":
            return "steer_limit"
        if offered == "received":
            await self.wire.send(
                SteerReceivedBody(
                    value=SteerReceivedValue(
                        steer_id=note.steer_id, text=note.text, subagent_run_id=note.subagent_run_id
                    )
                )
            )
        return None

    async def withdraw_steer(self, message: WithdrawSteer, *, subject: str | None, internal: bool) -> str | None:
        if not may_act_for(self.asker_subject, subject, internal=internal):
            return "not_asker"
        if self.wire.finished:
            return "turn_not_found"
        outcome = self.inbox.withdraw(message.steer_id)
        if outcome == "read":
            return "steer_read"
        if outcome == "withdrawn":
            await self.wire.send(SteerWithdrawnBody(value=SteerWithdrawnValue(steer_id=message.steer_id)))
        return None

    def cancel(self, *, subject: str | None, internal: bool, shown: ShownAnswer | None = None) -> str | None:
        if not may_act_for(self.asker_subject, subject, internal=internal):
            return "not_asker"
        if shown is not None:
            self.shown = shown
        self.stop()
        return None

    def take_cancel(
        self, message: CancelTurn, *, subject: str | None, internal: bool, shown: ShownAnswer | None
    ) -> str | None:
        if message.subagent_run_id is not None:
            return self.stop_subagent(message.subagent_run_id, subject=subject, internal=internal)
        return self.cancel(subject=subject, internal=internal, shown=shown)

    def stop_subagent(self, run_id: str, *, subject: str | None, internal: bool) -> str | None:
        if not may_act_for(self.asker_subject, subject, internal=internal):
            return "not_asker"
        self.subagents.stop(run_id)
        return None

    def interrupt(self) -> None:
        self.interrupted = self.stop() or self.interrupted

    def stop(self) -> bool:
        if self.task is None or self.task.done() or self.task.cancelling():
            return False
        return self.task.cancel()

    async def finish_cancelled(self) -> None:
        kept = self.fold.stopped(self.shown)
        result = TurnResult(
            message_id=self.message_id,
            text=kept.text,
            sources=kept.sources,
            cards=kept.cards,
            answer_meta=kept.answer_meta,
            reasoning_effort=self.reasoning_effort,
            interrupted=self.interrupted,
        )
        await self.finish(RunFinishedBody(outcome="cancelled", result=result))

from __future__ import annotations

import asyncio
import logging
import re
import time
from collections.abc import Callable
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any
from typing import Protocol

from agent.cards.registry import awaits_decision
from agent.common.answer_markdown_stream import MarkdownAnswerStream
from agent.common.wire_v2 import AnswerRetractedBody
from agent.common.wire_v2 import AnswerSnapshot
from agent.common.wire_v2 import CardBody
from agent.common.wire_v2 import CardRefusedBody
from agent.common.wire_v2 import CardRefusedValue
from agent.common.wire_v2 import CardValue
from agent.common.wire_v2 import EmptyValue
from agent.common.wire_v2 import EventBody
from agent.common.wire_v2 import MastheadBody
from agent.common.wire_v2 import MastheadValue
from agent.common.wire_v2 import StateSnapshotBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.common.wire_v2 import TextMessageEndBody
from agent.common.wire_v2 import TextMessageStartBody
from agent.common.wire_v2 import card_key

logger = logging.getLogger(__name__)


RELAY_WINDOW_S = 0.05


class Live(Protocol):
    def masthead(self, fields: dict[str, Any], prose: str = "") -> dict[str, Any] | None: ...

    def settle(self, prose: str, sources_text: str, fields: dict[str, Any] | None) -> Any: ...

    def tool_cards(self) -> list[dict[str, Any]]: ...

    def place(self, text: str) -> str: ...

    def card(self, payload: Any) -> dict[str, Any] | None: ...


@dataclass
class LiveProse:
    message_id: str


_PROSE: ContextVar[LiveProse | None] = ContextVar("live_prose", default=None)


def answer_streaming_enabled() -> bool:
    from agent.common.retrieval_settings import get_retrieval_setting

    return get_retrieval_setting("chat.answer_streaming", 1) == 1


@contextmanager
def bound_live_prose(message_id: str) -> Iterator[LiveProse]:
    prose = LiveProse(message_id)
    token = _PROSE.set(prose)
    try:
        yield prose
    finally:
        _PROSE.reset(token)


def _message_calls_tools(message: Any) -> bool:
    if message is None:
        return False
    if getattr(message, "tool_calls", None) or getattr(message, "tool_call_chunks", None):
        return True
    return bool((getattr(message, "additional_kwargs", None) or {}).get("tool_calls"))


def token_text(token: Any) -> str:
    if isinstance(token, str):
        return token
    if not isinstance(token, list):
        return ""
    return "".join(
        block.get("text") or ""
        for block in token
        if isinstance(block, dict) and block.get("type") in {"text", "output_text"}
    )


MODEL_NODE = "model"
SUMMARIZATION = "summarization"
_HANDED_MARKER_RE = re.compile(r"\[\[card:(\d+)\]\]")
_PASSAGE_ID_HINT_RE = re.compile(r"\[S\d", re.IGNORECASE)

LiveForCall = Callable[[frozenset[int]], Live | None]
ToolCards = Callable[[], list[dict[str, Any]]]


class MessagesAnswerRelay:
    def __init__(
        self,
        message_id: str,
        live: LiveForCall | None = None,
        *,
        tool_cards: ToolCards | None = None,
        node: str = MODEL_NODE,
    ) -> None:
        self._message_id = message_id
        self._live_for_call = live
        self._node = node
        self._tool_cards = tool_cards
        self._sent_cards: dict[int, str] = {}
        self._handed: set[int] = set()
        self._seen: set[str] = set()
        self._closed = False
        self._call: str | None = None
        self._finished = False  # the current call ended without asking for tools: the answer, unless a call follows
        self._begin(None)

    @classmethod
    def for_turn(
        cls, live: LiveForCall | None = None, tool_cards: ToolCards | None = None
    ) -> MessagesAnswerRelay | None:
        prose = _PROSE.get()
        return None if prose is None else cls(prose.message_id, live, tool_cards=tool_cards)

    def new_proposals(self) -> list[EventBody]:
        if self._tool_cards is None or self._closed:
            return []
        cards = enumerate(self._tool_cards())
        return [body for index, card in cards if awaits_decision(card) for body in self._card(index, card)]

    async def feed(self, message: Any, metadata: dict[str, Any] | None = None) -> list[EventBody]:
        kind = getattr(message, "type", None)
        if kind in {"tool", "ToolMessageChunk"}:
            self._handed.update(int(n) for n in _HANDED_MARKER_RE.findall(token_text(message.content)))
            return []
        if kind not in {"ai", "AIMessageChunk"} or self._closed:
            return []
        if metadata is not None and (
            metadata.get("langgraph_node") != self._node or metadata.get("lc_source") == SUMMARIZATION
        ):
            return []
        out: list[EventBody] = []
        if message.id != self._call:
            if message.id in self._seen:
                return []  # the graph repeating a reply it already streamed
            out += [*self._end_call(), *self._retract()]  # a model call follows: the one before was no answer
            self._begin(message.id)
        if self._tool_round or self._finished:
            return out
        if _message_calls_tools(message):
            self._tool_round = True
            return out + self._retract()
        out += self._show(self._reader.feed(token_text(message.content)))
        if kind == "ai" or getattr(message, "chunk_position", None) == "last":
            out += self._end_call()
        return out

    async def close(self) -> list[EventBody]:
        if self._closed:
            return []
        out = self._end_call()
        self._closed = True
        if not self._finished or not self._reader.emitted:
            return out
        out += await self._snapshot()
        tool_cards = self._guarded("tool cards", lambda live: live.tool_cards()) or []
        cards = [*tool_cards, *(self._fence_card(payload) for payload in self._reader.cards)]
        for index, card in enumerate(cards):
            out += self._card(index, card)
        return out

    def _card(self, index: int, card: dict[str, Any] | None) -> list[EventBody]:
        if card is None:
            return [CardRefusedBody(value=CardRefusedValue(index=index))]
        key = card_key(card)
        if self._sent_cards.get(index) == key:
            return []
        self._sent_cards[index] = key
        return [CardBody(value=CardValue(index=index, key=key, card=card))]

    def _begin(self, call: str | None) -> None:
        self._call = call
        if call is not None:
            self._seen.add(call)
        self._reader = MarkdownAnswerStream(first_card=max(self._handed, default=0) + 1)
        self._live: Live | None = None
        if call is not None and self._live_for_call is not None:
            try:
                self._live = self._live_for_call(frozenset(self._handed))
            except Exception:  # noqa: BLE001 - RUN_FINISHED carries it anyway
                logger.warning("answer_stream: the live answer failed", exc_info=True)
        self._tool_round = self._finished = self._shown = self._started = self._masthead_read = False
        self._pending = ""
        self._flushed_at: float | None = None

    def _end_call(self) -> list[EventBody]:
        if self._call is None or self._tool_round or self._finished:
            return []
        self._finished = True
        out = self._show(self._reader.finish())
        out += self._flush()
        if self._started:
            out.append(TextMessageEndBody(message_id=self._message_id))
        return out

    def _retract(self) -> list[EventBody]:
        if not self._shown:
            return []
        logger.info("answer_stream: a model call followed the streamed one; retracting its prose")
        self._shown = False
        self._pending = ""
        return [AnswerRetractedBody(value=EmptyValue())]

    def _show(self, delta: str) -> list[EventBody]:
        out: list[EventBody] = []
        if not self._masthead_read and self._reader.masthead is not None:
            self._masthead_read = True
            fields = self._reader.masthead
            meta = self._guarded("masthead", lambda live: live.masthead(fields))
            if meta:
                out += self._write(MastheadBody(value=MastheadValue(answer_meta=meta)))
        if not delta:
            return out
        if not self._started:
            self._started = True
            out += self._write(TextMessageStartBody(message_id=self._message_id))
        self._pending += self._placed(delta)
        now = time.monotonic()
        if self._flushed_at is None or now - self._flushed_at >= RELAY_WINDOW_S:
            out += self._flush()
        return out

    def _flush(self) -> list[EventBody]:
        if not self._pending:
            return []
        body = TextMessageContentBody(message_id=self._message_id, delta=self._pending)
        self._pending = ""
        self._flushed_at = time.monotonic()
        return [body]

    def _write(self, body: EventBody) -> list[EventBody]:
        self._shown = True
        return [*self._flush(), body]

    async def _snapshot(self) -> list[EventBody]:
        live = self._live
        if live is None:
            return []
        reader = self._reader
        try:
            settled = await asyncio.to_thread(live.settle, reader.emitted, reader.sources_text, reader.masthead)
        except Exception:  # noqa: BLE001 - RUN_FINISHED carries it anyway
            logger.warning("answer_stream: the live settle failed", exc_info=True)
            return []
        if settled is None:
            return []
        snapshot = AnswerSnapshot(
            text=self._placed(settled.content), sources=list(settled.sources), answer_meta=settled.answer_meta
        )
        return [StateSnapshotBody(snapshot=snapshot)]

    def _fence_card(self, payload: dict[str, Any] | None) -> dict[str, Any] | None:
        if payload is None:
            return None
        return self._guarded("card", lambda live: live.card(payload))

    def _placed(self, text: str) -> str:
        if "[[card:" not in text and not _PASSAGE_ID_HINT_RE.search(text):
            return text
        placed = self._guarded("placement", lambda live: live.place(text))
        return placed if isinstance(placed, str) else text

    def _guarded(self, what: str, call: Any) -> Any:
        if self._live is None:
            return None
        try:
            return call(self._live)
        except Exception:  # noqa: BLE001 - RUN_FINISHED carries it anyway
            logger.warning("answer_stream: the live %s failed", what, exc_info=True)
            return None

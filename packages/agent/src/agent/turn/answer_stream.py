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

from langchain_core.callbacks import AsyncCallbackHandler
from langchain_core.callbacks.manager import AsyncCallbackManager
from langchain_core.runnables.config import ensure_config

from agent.common import turn_status
from agent.common.answer_markdown_stream import MarkdownAnswerStream
from agent.common.answer_prose_stream import AnswerProseStream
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
    streamed: bool = False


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


class _ProseTokenHandler(AsyncCallbackHandler):
    def __init__(self, prose: LiveProse, live: Live | None) -> None:
        self._prose = prose
        self._live = live
        self._reader: AnswerProseStream | None = None
        self._reset()

    def _reset(self) -> None:
        self._masthead_read = self._settled = self._started = self._ended = False
        self._shown = False
        self._cards = 0
        self._pending = ""
        self._flushed_at: float | None = None

    async def on_chat_model_start(self, *args: Any, **kwargs: Any) -> None:
        self._reader = None if self._prose.streamed else AnswerProseStream()
        self._reset()

    async def on_llm_new_token(self, token: Any, **kwargs: Any) -> None:
        reader = self._reader
        if reader is None:
            return
        delta = reader.feed(token_text(token))
        if not self._masthead_read and reader.masthead is not None:
            self._masthead_read = True
            self._show_masthead(reader.masthead)
        if delta:
            self._append(self._placed(delta))
        if reader.closed and not self._settled:
            self._settled = True
            self._end()
            await self._settle_prose(reader)
            tool_cards = self._guarded("tool cards", lambda live: live.tool_cards()) or []
            for card in tool_cards if reader.emitted else ():
                self._show_card(card)
            self._cards = len(tool_cards)
            self._show_envelope_cards(reader.take_cards())
        elif self._settled:
            self._show_envelope_cards(reader.take_cards())

    async def on_llm_end(self, response: Any, **kwargs: Any) -> None:
        self._reader = None
        if self._shown and _calls_tools(response):
            logger.info("answer_stream: the streamed call asked for tools; retracting its prose")
            self._write(AnswerRetractedBody(value=EmptyValue()))
            self._prose.streamed = False
            return
        self._end()

    def _append(self, delta: str) -> None:
        if not self._started:
            self._started = True
            self._write(TextMessageStartBody(message_id=self._prose.message_id))
        self._pending += delta
        now = time.monotonic()
        if self._flushed_at is None or now - self._flushed_at >= RELAY_WINDOW_S:
            self._flush()

    def _flush(self) -> None:
        if not self._pending:
            return
        body = TextMessageContentBody(message_id=self._prose.message_id, delta=self._pending)
        self._pending = ""
        self._flushed_at = time.monotonic()
        turn_status.emit(body)

    def _end(self) -> None:
        if self._started and not self._ended:
            self._ended = True
            self._write(TextMessageEndBody(message_id=self._prose.message_id))

    def _write(self, body: EventBody) -> None:
        self._flush()
        self._shown = self._prose.streamed = True
        turn_status.emit(body)

    def _show_masthead(self, fields: dict[str, Any]) -> None:
        meta = self._guarded("masthead", lambda live: live.masthead(fields))
        if meta:
            self._write(MastheadBody(value=MastheadValue(answer_meta=meta)))

    async def _settle_prose(self, reader: AnswerProseStream) -> None:
        if not reader.emitted or self._live is None:
            return
        live = self._live
        try:
            settled = await asyncio.to_thread(live.settle, reader.emitted, reader.sources_text, reader.masthead)
        except Exception:  # noqa: BLE001 - RUN_FINISHED carries it anyway
            logger.warning("answer_stream: the live settle failed", exc_info=True)
            return
        if settled is None:
            return
        snapshot = AnswerSnapshot(
            text=self._placed(settled.content), sources=list(settled.sources), answer_meta=settled.answer_meta
        )
        self._write(StateSnapshotBody(snapshot=snapshot))

    def _placed(self, text: str) -> str:
        if "[[card:" not in text:
            return text
        placed = self._guarded("placement", lambda live: live.place(text))
        return placed if isinstance(placed, str) else text

    def _show_envelope_cards(self, payloads: list[dict[str, Any]]) -> None:
        for payload in payloads:
            card = self._guarded("card", lambda live, payload=payload: live.card(payload))
            if card is None:
                self._write(CardRefusedBody(value=CardRefusedValue(index=self._cards)))
                self._cards += 1
            else:
                self._show_card(card)

    def _show_card(self, card: dict[str, Any]) -> None:
        self._write(CardBody(value=CardValue(index=self._cards, key=card_key(card), card=card)))
        self._cards += 1

    def _guarded(self, what: str, call: Any) -> Any:
        if self._live is None:
            return None
        try:
            return call(self._live)
        except Exception:  # noqa: BLE001 - RUN_FINISHED carries it anyway
            logger.warning("answer_stream: the live %s failed", what, exc_info=True)
            return None


def _calls_tools(response: Any) -> bool:
    generations = getattr(response, "generations", None) or []
    return any(_message_calls_tools(getattr(g, "message", None)) for batch in generations for g in batch)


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


def streaming_call(
    llm: Any, messages_config: dict[str, Any] | None = None, *, live: Live | None = None
) -> tuple[Any, dict[str, Any] | None]:
    prose = _PROSE.get()
    if prose is None or prose.streamed or not hasattr(llm, "bind"):
        return llm, None
    config = ensure_config(messages_config)
    inherited = config.get("callbacks")
    if inherited is None:
        manager = AsyncCallbackManager(handlers=[])
    elif isinstance(inherited, list):
        manager = AsyncCallbackManager(handlers=list(inherited), inheritable_handlers=list(inherited))
    else:
        manager = inherited.copy()
    manager.add_handler(_ProseTokenHandler(prose, live), inherit=True)
    return llm.bind(stream=True), {**config, "callbacks": manager}


MODEL_NODE = "model"
_HANDED_MARKER_RE = re.compile(r"\[\[card:(\d+)\]\]")

LiveForCall = Callable[[frozenset[int]], Live | None]


class MessagesAnswerRelay:
    def __init__(self, message_id: str, live: LiveForCall | None = None, *, node: str = MODEL_NODE) -> None:
        self._message_id = message_id
        self._live_for_call = live
        self._node = node
        self._handed: set[int] = set()
        self._seen: set[str] = set()
        self._closed = False
        self._call: str | None = None
        self._finished = False  # the current call ended without asking for tools: the answer, unless a call follows
        self._begin(None)

    @classmethod
    def for_turn(cls, live: LiveForCall | None = None) -> MessagesAnswerRelay | None:
        prose = _PROSE.get()
        return None if prose is None else cls(prose.message_id, live)

    async def feed(self, message: Any, metadata: dict[str, Any] | None = None) -> list[EventBody]:
        kind = getattr(message, "type", None)
        if kind in {"tool", "ToolMessageChunk"}:
            self._handed.update(int(n) for n in _HANDED_MARKER_RE.findall(token_text(message.content)))
            return []
        if kind not in {"ai", "AIMessageChunk"} or self._closed:
            return []
        if metadata is not None and metadata.get("langgraph_node") != self._node:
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
            body: EventBody = CardRefusedBody(value=CardRefusedValue(index=index))
            if card is not None:
                body = CardBody(value=CardValue(index=index, key=card_key(card), card=card))
            out.append(body)
        return out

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
        if "[[card:" not in text:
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

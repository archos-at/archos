from __future__ import annotations

from collections.abc import Callable
from collections.abc import Collection
from collections.abc import Iterable
from collections.abc import Sequence
from typing import Any

from langchain_core.messages import ToolMessage

from agent.common.message_utils import content_to_text
from agent.common.tool_calls import FETCH_FAILED_MARKER
from agent.common.tool_calls import fetch_signature


def repeat_fetches(calls: Sequence[Any], executed: Sequence[str]) -> list[Any]:
    seen = set(executed or ())
    repeats: list[Any] = []
    for call in calls:
        signature = fetch_signature(call)
        if signature is None:
            continue
        if signature in seen:
            repeats.append(call)
            continue
        seen.add(signature)
    return repeats


def signatures_of(calls: Sequence[Any]) -> frozenset[str]:
    return frozenset(signature for call in calls if (signature := fetch_signature(call)) is not None)


def fetch_failed(message: ToolMessage) -> bool:
    content = str(message.content or "")
    return getattr(message, "status", None) == "error" or content.lstrip().startswith(FETCH_FAILED_MARKER)


def failed_call_ids(messages: Iterable[Any]) -> set[str]:
    return {
        str(getattr(message, "tool_call_id", "") or "")
        for message in messages
        if isinstance(message, ToolMessage) and fetch_failed(message)
    }


def ran_signatures(ran: Sequence[Any], failed_ids: set[str]) -> list[str]:
    return [
        signature
        for call in ran
        if str(call.get("id") or "") not in failed_ids and (signature := fetch_signature(call)) is not None
    ]


def assistant_checkpoint(response: Any) -> str | None:
    text = " ".join(content_to_text(getattr(response, "content", "") or "").split())
    if not text or text.startswith("```"):
        return None
    return text


REPEAT_FETCH_PREFIX = (
    "Repeated call: this call already ran identically in this turn and was not executed "
    "again. Below is its earlier result, unchanged — continue with a different place "
    "or a different question."
)

WIDTH_CAP_MESSAGE = (
    "Not executed: this round requested more parallel calls than a round may "
    "run. The first calls of the round ran; this one did not. Make it again in the next "
    "round if you still need it after the results above."
)

REPEAT = "repeat"
REFUSED = "refused"
WIDTH = "width"


def withheld_calls(
    calls: Sequence[dict[str, Any]],
    fetched: Collection[str],
    refusal: Callable[[dict[str, Any]], str | None],
    max_calls: int,
) -> dict[str, str]:
    withheld: dict[str, str] = {}
    running: list[str] = []
    for call in calls:
        call_id = str(call.get("id") or "")
        signature = fetch_signature(call)
        if signature is not None and signature in fetched:
            withheld[call_id] = REPEAT
        elif refusal(call) is not None:
            withheld[call_id] = REFUSED
        else:
            running.append(call_id)
    if max_calls > 0:
        withheld.update(dict.fromkeys(running[max_calls:], WIDTH))
    return withheld


def repeat_answer(earlier: str) -> str:
    return f"{REPEAT_FETCH_PREFIX}\n\n{earlier}"

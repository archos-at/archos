from __future__ import annotations

import json
import re
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from pydantic import ValidationError

from agent.common.answer_envelope import WORK_ITEMS_MAX
from agent.common.answer_envelope import WORK_TEXT_MAX_CHARS
from agent.common.answer_envelope import AnswerKind
from agent.common.answer_envelope import AnswerMeta
from agent.common.answer_markdown_stream import CARD_FENCE_INFO
from agent.common.answer_markdown_stream import FRONT_MATTER_DELIMITER
from agent.common.answer_markdown_stream import HEADER_KEYS
from agent.common.answer_markdown_stream import card_placeholder

MASTHEAD_KEYS = ("kind", "summary", "verdict", "topic", "context", "callout", "takeaways", "work")
VERDICT_SEPARATOR = "|"
UNREAD_VERDICT = "verdict"
UNREAD_CARD = "card"

_PROPOSAL_ID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
_FIRST_SENTENCE_RE = re.compile(r"^(.*?[.!?])(?:\s|$)", re.S)
_SKILL_PATH_RE = re.compile(r"^/skills/(?:[^/]+/)*(?P<name>[^/]+)/SKILL\.md$")


def flat_verdict(line: str, topic: str | None) -> dict[str, Any] | None:
    parts = [part.strip() for part in line.split(VERDICT_SEPARATOR)]
    value = parts[0]
    subject = parts[1] if len(parts) > 1 and parts[1] else (topic or "").strip()
    if not value or not subject:
        return None
    verdict: dict[str, Any] = {"value": value, "subject": subject}
    if len(parts) > 2 and parts[2]:
        named = [piece.strip() for piece in parts[2].split(",", 2)]
        verdict["reference"] = dict(zip(("document", "section", "edition"), named, strict=False))
    return verdict


def answer_meta_from_fields(fields: Mapping[str, Any] | None) -> AnswerMeta | None:
    picked = {key: value for key, value in (fields or {}).items() if key in MASTHEAD_KEYS}
    if isinstance(picked.get("verdict"), str):
        topic = picked.get("topic") if isinstance(picked.get("topic"), str) else None
        picked["verdict"] = flat_verdict(picked["verdict"], topic)
    try:
        meta = AnswerMeta.model_validate({key: value for key, value in picked.items() if value is not None})
    except ValidationError:
        return None
    return None if meta.empty else meta


def unread_parts(fields: Mapping[str, Any] | None, meta: AnswerMeta | None, cards: Sequence[Any]) -> list[str]:
    written = bool((fields or {}).get("verdict"))
    unread = [UNREAD_VERDICT] if written and (meta is None or meta.verdict is None) else []
    return unread + [UNREAD_CARD for card in cards if card is None]


def header_text(fields: Mapping[str, Any] | None) -> str:
    lines = [f"{key}: {fields[key]}" for key in HEADER_KEYS if fields and isinstance(fields.get(key), str)]
    return "\n".join([FRONT_MATTER_DELIMITER, *lines, FRONT_MATTER_DELIMITER]) + "\n" if lines else ""


def card_fence(payload: Any) -> str:
    return f"```{CARD_FENCE_INFO}\n{json.dumps(payload, ensure_ascii=False)}\n```"


def with_card_fences(content: str, placed: Mapping[int, Any]) -> str:
    for position, payload in placed.items():
        content = content.replace(card_placeholder(position), card_fence(payload), 1)
    return content


def proposed_work(results: Sequence[str]) -> dict[str, Any] | None:
    proposed: list[dict[str, str]] = []
    for text in results:
        stripped = text.strip()
        if not stripped.startswith("Proposed"):
            continue
        sentence = _FIRST_SENTENCE_RE.match(stripped)
        item = {"text": (sentence.group(1) if sentence else stripped.splitlines()[0])[:WORK_TEXT_MAX_CHARS]}
        if (found := _PROPOSAL_ID_RE.search(stripped)) is not None:
            item["ref"] = found.group(0).lower()
        proposed.append(item)
    return {"proposed": proposed[:WORK_ITEMS_MAX]} if proposed else None


def skills_read(calls: Sequence[Mapping[str, Any]]) -> tuple[str, ...]:
    names: list[str] = []
    for call in calls:
        if call.get("name") != "read_file":
            continue
        path = str((call.get("args") or {}).get("file_path") or "")
        if (found := _SKILL_PATH_RE.match(path)) is not None and found.group("name") not in names:
            names.append(found.group("name"))
    return tuple(names)


def derive_answer_kind(meta: AnswerMeta | None, *, handed_off: bool, proposed: bool, retrieved: bool) -> AnswerKind:
    if handed_off:
        return "handoff"
    if proposed:
        return "work"
    if meta is not None and meta.verdict is not None:
        return "ruling"
    if not retrieved and meta is None:
        return "direct"
    return "walkthrough"

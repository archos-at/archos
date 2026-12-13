from __future__ import annotations

import base64
import json
import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from agent.common.openrouter import pinned_http_client
from scripts.drawing_reading_eval import source

URL = "https://openrouter.ai/api/v1/chat/completions"
DECISIONS_URL = source.string_constant(source.MODEL, "DEFAULT_DECISIONS_URL")
DECISION_MODEL = source.string_constant(source.MODEL, "DEFAULT_DECISION_MODEL")
PREFERRED = source.string_array(source.PROVIDER, "DEFAULT_PREFERRED_PROVIDERS")
PINNED = {"zdr": True, "data_collection": "deny", "only": PREFERRED, "allow_fallbacks": False}
ROUTED = {"zdr": True, "data_collection": "deny", "order": PREFERRED, "allow_fallbacks": True}
DESCRIBE_TOKENS = int(source.number_constant(source.DESCRIBE, "MOST_TOKENS"))
TRANSCRIBE_TOKENS = int(source.number_constant(source.TRANSCRIBE, "MOST_TOKENS"))
NO_TEXT = source.string_constant(source.TRANSCRIBE, "NO_TEXT")
CUT_OFF = "length"
TIMEOUT = 180.0
ATTEMPTS = 3
JUDGE_TOKENS = 4000
KEY_NAMES = ("OPENROUTER_API_KEY", "OPENROUTER_KEY")
JUDGE_INSTRUCTIONS = (
    "You check what a text says about one page of an architect's project document. The text is what a "
    "reading of the page produced. For each numbered claim decide whether the text states it or plainly "
    "implies it. A claim the text does not mention does not hold; a claim the text contradicts does not "
    "hold. Judge the substance: the text may use other words or another language. Use no knowledge of your own "
    "about the page or the building. Answer every claim."
)


class SpendStopped(RuntimeError):
    pass


def key_from(path: Path | None) -> str | None:
    if path is not None:
        for line in path.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() in KEY_NAMES and value.strip():
                return value.strip().strip("'\"")
    return next((os.environ[name] for name in KEY_NAMES if os.environ.get(name)), None)


@dataclass
class Spend:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0


class Asker:
    def __init__(self, key: str, max_cost: float) -> None:
        self.client = pinned_http_client(timeout=TIMEOUT, headers={"Authorization": f"Bearer {key}"})
        self.max_cost = max_cost
        self.spend: dict[str, Spend] = {}
        self.lock = threading.Lock()
        self.tabs = threading.local()

    def total(self) -> float:
        return sum(spent.cost_usd for spent in self.spend.values())

    @contextmanager
    def tab(self) -> Iterator[Spend]:
        self.tabs.open = Spend()
        try:
            yield self.tabs.open
        finally:
            self.tabs.open = None

    def _book(self, model: str, usage: dict[str, Any]) -> None:
        spent_here = Spend(
            1,
            int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0),
            int(usage.get("completion_tokens") or usage.get("output_tokens") or 0),
            float(usage.get("cost") or 0.0),
        )
        with self.lock:
            for spent in (self.spend.setdefault(model, Spend()), getattr(self.tabs, "open", None)):
                if spent is not None:
                    spent.calls += spent_here.calls
                    spent.input_tokens += spent_here.input_tokens
                    spent.output_tokens += spent_here.output_tokens
                    spent.cost_usd += spent_here.cost_usd

    def post(self, url: str, body: dict[str, Any]) -> dict[str, Any]:
        if self.total() >= self.max_cost:
            raise SpendStopped(f"spent USD {self.total():.2f} of --max-cost {self.max_cost}")
        for attempt in range(ATTEMPTS):
            reply = self.client.post(url, json=body)
            if reply.status_code < 500 and reply.status_code != 429:
                break
            time.sleep(2 * (attempt + 1))
        if reply.status_code != 200:
            raise RuntimeError(f"{body['model']} answered {reply.status_code}: {reply.text[:300]}")
        answer = reply.json()
        self._book(body["model"], answer.get("usage") or {})
        return answer

    def complete(self, body: dict[str, Any]) -> tuple[str, str]:
        answer = self.post(URL, body)
        choice = answer["choices"][0]
        return choice["message"].get("content") or "", choice.get("finish_reason") or ""


def _picture(jpeg: bytes) -> dict[str, Any]:
    return {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{base64.b64encode(jpeg).decode()}"}}


def chat_body(
    model: str,
    instructions: str,
    parts: list[dict[str, Any]],
    max_tokens: int,
    response_format: dict[str, Any] | None,
    effort: str = "none",
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "system", "content": instructions}, {"role": "user", "content": parts}],
        "max_tokens": max_tokens,
        "temperature": 0,
    }
    if response_format is not None:
        body["response_format"] = response_format
    return body | {"provider": PINNED, "reasoning": {"effort": effort}}


def _first_json(text: str) -> Any:
    text = text.strip()
    for fence in ("```json", "```"):
        if text.startswith(fence) and text.endswith("```"):
            text = text[len(fence) : -3].strip()
            break
    return json.JSONDecoder().raw_decode(text)[0]


def describe(asker: Asker, model: str, jpeg: bytes, lettered: bool) -> dict[str, Any]:
    instructions, lettered_note, unlettered_note = source.describe_prompt()
    shape = {
        "type": "json_schema",
        "json_schema": {"name": "depiction", "strict": True, "schema": source.depiction_schema()},
    }
    parts = [{"type": "text", "text": lettered_note if lettered else unlettered_note}, _picture(jpeg)]
    text, finish = asker.complete(chat_body(model, instructions, parts, DESCRIBE_TOKENS, shape))
    if finish == CUT_OFF:
        text, finish = asker.complete(chat_body(model, instructions, parts, DESCRIBE_TOKENS * 2, shape))
    return _first_json(text)


def transcribe(asker: Asker, model: str, jpeg: bytes) -> str | None:
    text, finish = asker.complete(
        chat_body(model, source.transcribe_prompt(), [_picture(jpeg)], TRANSCRIBE_TOKENS, None)
    )
    if finish == CUT_OFF:
        text, _ = asker.complete(
            chat_body(model, source.transcribe_prompt(), [_picture(jpeg)], TRANSCRIBE_TOKENS * 2, None)
        )
    text = text.strip()
    return None if text == NO_TEXT else text


def look(asker: Asker, model: str, jpeg: bytes) -> dict[str, Any]:
    body = {"model": model, "state": [_picture(jpeg)], "questions": source.look_questions(), "provider": ROUTED}
    return asker.post(DECISIONS_URL, body)["answers"]


def judge(asker: Asker, model: str, read: str, claims: dict[str, str]) -> dict[str, bool]:
    ids = sorted(claims)
    verdict = {
        "type": "object",
        "properties": {"id": {"type": "string", "enum": ids}, "holds": {"type": "boolean"}},
        "required": ["id", "holds"],
        "additionalProperties": False,
    }
    schema = {
        "type": "object",
        "properties": {"verdicts": {"type": "array", "items": verdict}},
        "required": ["verdicts"],
        "additionalProperties": False,
    }
    asked = "\n".join(f"{claim_id}: {claims[claim_id]}" for claim_id in ids)
    parts = [{"type": "text", "text": f"Text:\n<<<\n{read}\n>>>\n\nClaims:\n{asked}"}]
    shape = {"type": "json_schema", "json_schema": {"name": "verdicts", "strict": True, "schema": schema}}
    text, _ = asker.complete(chat_body(model, JUDGE_INSTRUCTIONS, parts, JUDGE_TOKENS, shape, effort="low"))
    found = {item["id"]: bool(item["holds"]) for item in _first_json(text)["verdicts"] if item.get("id") in claims}
    return {claim_id: found.get(claim_id, False) for claim_id in ids}

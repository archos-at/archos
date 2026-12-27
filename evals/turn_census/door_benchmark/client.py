from __future__ import annotations

import datetime as dt
import json
import time
from dataclasses import dataclass
from dataclasses import field
from typing import Any

import httpx
from door import Door

from agent.common import residency
from agent.common.openrouter import PLATFORM_FIXED
from agent.common.openrouter import pinned_http_client

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MODEL = "anthropic/claude-haiku-5.5"
MAX_STEPS = 40
ANSWER_TOKENS = 4000
ATTEMPTS = 5

FRAME = """You are an assistant that helps the person with their work, using the tools below. \
Use the tools to find out what you do not know. Answer in the person's language, briefly and to the point. \
When you have enough information, answer; do not ask for permission to look something up.

Today's date is {today}.

# MCP Server Instructions

The following MCP servers have provided instructions for how to use their tools and resources:

## {server}
{instructions}"""


@dataclass
class Spent:
    prompt: int = 0
    cached: int = 0
    completion: int = 0
    dollars: float = 0.0

    def add(self, usage: dict[str, Any]) -> None:
        self.prompt += usage["prompt_tokens"]
        self.cached += (usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0
        self.completion += usage["completion_tokens"]
        self.dollars += usage.get("cost") or 0.0


@dataclass
class Conversation:
    door: Door
    key: str
    model: str = MODEL
    messages: list[dict[str, Any]] = field(default_factory=list)
    calls: list[dict[str, Any]] = field(default_factory=list)
    spent: Spent = field(default_factory=Spent)

    def __post_init__(self) -> None:
        frame = FRAME.format(
            today=dt.date.today().isoformat(), server=self.door.server, instructions=self.door.instructions
        )
        self.messages = [{"role": "system", "content": frame}]
        self.http = pinned_http_client(timeout=180, trust_env=False)

    def say(self, question: str) -> str:
        self.messages.append({"role": "user", "content": question})
        for _ in range(MAX_STEPS):
            message = self.next_message()
            self.messages.append(message)
            if not message.get("tool_calls"):
                return message.get("content") or ""
            self.messages += [self.run(call) for call in message["tool_calls"]]
        return ""

    def next_message(self) -> dict[str, Any]:
        body = PLATFORM_FIXED.apply(
            {
                "model": self.model,
                "max_tokens": ANSWER_TOKENS,
                "messages": self.messages,
                "tools": [{"type": "function", "function": tool} for tool in self.door.tools],
                "cache_control": {"type": "ephemeral"},
                "usage": {"include": True},
            }
        )
        reply = completion(self.http, body, self.key)
        self.spent.add(reply["usage"])
        message = reply["choices"][0]["message"]
        return {name: message[name] for name in ("role", "content", "tool_calls") if message.get(name)}

    def run(self, call: dict[str, Any]) -> dict[str, Any]:
        name = call["function"]["name"]
        started = time.monotonic()
        try:
            arguments = json.loads(call["function"]["arguments"] or "{}")
            shown = self.door.call(name, arguments)
            text, error = shown.text, shown.error
        except json.JSONDecodeError as problem:
            arguments, text, error = call["function"]["arguments"], f"Invalid JSON in the arguments: {problem}", True
        seconds = round(time.monotonic() - started, 2)
        self.calls.append(
            {
                "tool": name,
                "arguments": arguments,
                "characters": len(text),
                "error": error,
                "lookup": name in self.door.lookups,
                "seconds": seconds,
            }
        )
        return {"role": "tool", "tool_call_id": call["id"], "content": text}


def completion(http: httpx.Client, body: dict[str, Any], key: str) -> dict[str, Any]:
    url, _route = residency.enforce(OPENROUTER_URL)
    reason = ""
    for attempt in range(ATTEMPTS):
        answer = http.post(url, json=body, headers={"Authorization": f"Bearer {key}"})
        reply = answer.json() if answer.is_success else {}
        if reply.get("choices"):
            return reply
        reason = f"{answer.status_code} {answer.text[:300]}"
        if answer.is_client_error and answer.status_code != httpx.codes.TOO_MANY_REQUESTS:
            break
        time.sleep(2**attempt)
    raise RuntimeError(f"the model did not answer: {reason}")

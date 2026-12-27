from __future__ import annotations

import json
import time
from dataclasses import dataclass
from dataclasses import field
from typing import Any

import httpx

CHANNELS = ("structured", "text")
RESULT_TOKENS = 25_000
CHARACTERS_PER_TOKEN = 4
LIST_RESOURCES = "ListMcpResourcesTool"
READ_RESOURCE = "ReadMcpResourceTool"
PROTOCOL = "2025-11-25"
CLIENT = {"name": "door-benchmark", "version": "1"}

RESOURCE_TOOLS = [
    {
        "name": LIST_RESOURCES,
        "description": "List available resources from configured MCP servers.",
        "parameters": {"type": "object", "properties": {"server": {"type": "string"}}, "additionalProperties": False},
    },
    {
        "name": READ_RESOURCE,
        "description": "Reads a specific resource from an MCP server, identified by server name and resource URI.",
        "parameters": {
            "type": "object",
            "properties": {"server": {"type": "string"}, "uri": {"type": "string"}},
            "required": ["server", "uri"],
            "additionalProperties": False,
        },
    },
]


@dataclass
class Shown:
    text: str
    error: bool = False


@dataclass
class Door:
    url: str
    token: str
    channel: str = "structured"
    instructions: str = ""
    server: str = ""
    tools: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.http = httpx.Client(timeout=300, trust_env=False)
        hello = self.rpc("initialize", {"protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": CLIENT})
        self.instructions = hello.get("instructions", "")
        self.server = hello["serverInfo"]["name"]
        self.prefix = f"mcp__{self.server}__"
        self.lookups = {
            self.prefix + "search-operations",
            self.prefix + "describe-operation",
            LIST_RESOURCES,
            READ_RESOURCE,
        }
        listed = self.rpc("tools/list", {})["tools"]
        self.tools = [
            {"name": self.prefix + tool["name"], "description": tool["description"], "parameters": tool["inputSchema"]}
            for tool in listed
            if "model" in tool.get("_meta", {}).get("ui", {}).get("visibility", ["model"])
        ] + RESOURCE_TOOLS

    def rpc(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        headers = {
            "authorization": f"Bearer {self.token}",
            "accept": "application/json, text/event-stream",
            "mcp-protocol-version": PROTOCOL,
        }
        message = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        while True:
            answer = self.http.post(self.url, json=message, headers=headers)
            if answer.status_code != httpx.codes.TOO_MANY_REQUESTS:
                break
            time.sleep(int(answer.headers.get("retry-after", "5")))
        reply = rpc_reply(answer)
        if "error" in reply:
            raise DoorError(str(reply["error"].get("message", reply["error"])))
        return reply["result"]

    def call(self, name: str, arguments: dict[str, Any]) -> Shown:
        try:
            if name == LIST_RESOURCES:
                return Shown(json.dumps(self.rpc("resources/list", {})["resources"], ensure_ascii=False))
            if name == READ_RESOURCE:
                contents = self.rpc("resources/read", {"uri": arguments.get("uri", "")})["contents"]
                return capped("\n".join(part.get("text", "") for part in contents))
            result = self.rpc("tools/call", {"name": name.removeprefix(self.prefix), "arguments": arguments})
        except DoorError as problem:
            return Shown(f"MCP error: {problem}", error=True)
        return shown_result(result, self.channel)


class DoorError(Exception):
    pass


def rpc_reply(answer: httpx.Response) -> dict[str, Any]:
    if answer.is_error:
        raise DoorError(f"{answer.status_code} {answer.text[:400]}")
    if "text/event-stream" not in answer.headers.get("content-type", ""):
        return answer.json()
    events = [line.removeprefix("data:").strip() for line in answer.text.splitlines() if line.startswith("data:")]
    replies = [json.loads(event) for event in events if event]
    return next(reply for reply in replies if "result" in reply or "error" in reply)


def shown_result(result: dict[str, Any], channel: str) -> Shown:
    failed = bool(result.get("isError"))
    structured = result.get("structuredContent")
    if channel == "structured" and structured is not None and not failed:
        return capped(json.dumps(structured, ensure_ascii=False, separators=(",", ":")))
    blocks = [block.get("text", f"[{block.get('type')}]") for block in result.get("content", [])]
    shown = capped("\n".join(blocks))
    return Shown(shown.text, failed or shown.error)


def capped(text: str) -> Shown:
    tokens = len(text) // CHARACTERS_PER_TOKEN
    if tokens <= RESULT_TOKENS:
        return Shown(text)
    return Shown(
        f"Error: result ({tokens} tokens) exceeds maximum allowed tokens ({RESULT_TOKENS}). "
        "Use pagination, filtering, or limit parameters to reduce the response size.",
        error=True,
    )

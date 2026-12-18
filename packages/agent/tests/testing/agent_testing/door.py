from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
from typing import Any
from unittest.mock import MagicMock


def door_result(answer: dict[str, Any] | int) -> dict[str, Any]:
    if isinstance(answer, int):
        text = f"refused (HTTP {answer})"
        return {
            "isError": True,
            "content": [{"type": "text", "text": text}],
            "structuredContent": {"problem": {"status": answer}},
        }
    return {"content": [{"type": "text", "text": json.dumps(answer)}], "structuredContent": answer}


class DoorTransport:
    """The door (/api/mcp) at the HTTP opener: a dict is what the operation answered, an int under 500 the
    route's refusal (a result, as the door answers it), an int from 500 or an exception a door that failed."""

    def __init__(self, *answers: Any) -> None:
        self.answers = list(answers)
        self.requests: list[urllib.request.Request] = []

    def calls(self) -> list[dict[str, Any]]:
        return [json.loads(request.data)["params"]["arguments"] for request in self.requests]

    def bodies(self) -> list[dict[str, Any]]:
        return [{key: value for key, value in call["input"].items() if key != "act"} for call in self.calls()]

    def __call__(self, request: urllib.request.Request, timeout: float) -> Any:
        self.requests.append(request)
        answer = self.answers.pop(0)
        if isinstance(answer, BaseException):
            raise answer
        if isinstance(answer, int) and answer >= 500:
            raise urllib.error.HTTPError(request.full_url, answer, "refused", {}, io.BytesIO(b'{"error":"nope"}'))
        response = MagicMock()
        message = {"jsonrpc": "2.0", "id": 1, "result": door_result(answer)}
        response.__enter__.return_value.read.return_value = json.dumps(message).encode("utf-8")
        response.__enter__.return_value.headers = {"Content-Type": "application/json"}
        return response

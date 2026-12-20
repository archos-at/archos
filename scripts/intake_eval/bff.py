from __future__ import annotations

import contextlib
import io
import json
import shutil
import subprocess
import tempfile
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

from agent.common.merged_routes import as_route_call

from .fixture import REPO_ROOT
from .fixture import Fixture

GATE = Path(__file__).with_name("gate.ts")
WORKSPACE = REPO_ROOT / "apps" / "workspace"
INSTALL = "bun install --frozen-lockfile (in apps/workspace)"
JOB_ID = "intake-eval-job"
_VALUE_WORDS = frozenset({"act", "view"})


class GateError(RuntimeError): ...


class Gate:
    def __init__(self) -> None:
        bun = shutil.which("bun")
        if bun is None:
            raise GateError("bun is not on the PATH; the intake route's logic runs under bun (gate.ts)")
        if not (WORKSPACE / "node_modules").is_dir():
            raise GateError(f"apps/workspace has no node_modules, and gate.ts imports its packages: run {INSTALL}")
        self._stderr = tempfile.TemporaryFile()
        self._process = subprocess.Popen(
            [bun, "--no-install", "run", str(GATE)],
            cwd=REPO_ROOT,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self._stderr,
        )
        self._lock = threading.Lock()

    def ask(self, request: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            assert self._process.stdin is not None and self._process.stdout is not None
            with contextlib.suppress(BrokenPipeError):
                self._process.stdin.write((json.dumps(request, ensure_ascii=False) + "\n").encode("utf-8"))
                self._process.stdin.flush()
            line = self._process.stdout.readline().decode("utf-8")
        if not line:
            raise GateError(self._ended())
        return json.loads(line)

    def _ended(self) -> str:
        self._process.wait(timeout=10)
        self._stderr.seek(0)
        said = self._stderr.read().decode("utf-8", "replace").strip()
        missing = "Cannot find package" in said or "Cannot find module" in said
        hint = f"\napps/workspace's packages are missing or stale: run {INSTALL}" if missing else ""
        return f"gate.ts exited with {self._process.returncode}; its stderr:\n{said or '(empty)'}{hint}"

    def close(self) -> None:
        if self._process.stdin:
            with contextlib.suppress(BrokenPipeError):
                self._process.stdin.close()
        self._process.wait(timeout=10)
        self._stderr.close()


class FakeIntakeBff:
    def __init__(self, fixture: Fixture, gate: Gate) -> None:
        self.fixture = fixture
        self.gate = gate
        self.profile: dict[str, Any] = gate.ask({"op": "empty"})["profile"]
        self.records: list[dict[str, Any]] = []
        self.finish_body: dict[str, Any] | None = None
        self.proposals: list[dict[str, Any]] = []
        self.need_labels: set[str] = set()
        self._lock = threading.Lock()

    def answers(self) -> dict[str, Any]:
        return {
            "needs": self.needs,
            "record": self.record,
            "withdraw": self.withdraw,
            "propose": self.propose,
            "finish": self.finish,
        }

    def needs(self, body: dict[str, Any]) -> dict[str, Any] | int:
        if body.get("jobId") != JOB_ID:
            return 409
        with self._lock:
            needs = self.gate.ask({"op": "needs", "profile": self.profile, "mode": "active", "dismissed": []})
            self.need_labels.update(str(need.get("label") or "") for need in needs["needs"])
        return {
            "needs": needs["needs"],
            "unreadFiles": self.fixture.names,
            "description": self.fixture.description,
            "location": None,
            "mode": "active",
            "previousSummary": None,
        }

    def record(self, body: dict[str, Any]) -> dict[str, Any] | int:
        if body.get("jobId") != JOB_ID:
            return 409
        with self._lock:
            answer = self.gate.ask(
                {"op": "record", "profile": self.profile, "body": body, "readableFiles": self.fixture.names}
            )
            if answer.get("status") != 200:
                return int(answer.get("status") or 500)
            self.profile = answer["profile"]
            for value, result in zip(body["values"], answer["results"], strict=True):
                self.records.append({**result, "value": value["value"], **value["evidence"]})
        return {"results": answer["results"], "opened": answer["opened"]}

    def withdraw(self, body: dict[str, Any]) -> dict[str, Any] | int:
        if body.get("jobId") != JOB_ID:
            return 409
        with self._lock:
            answer = self.gate.ask({"op": "withdraw", "profile": self.profile, "body": body})
            if answer.get("status") != 200:
                return int(answer.get("status") or 500)
            self.profile = answer["profile"]
            self.records.extend(dict(result) for result in answer["results"])
        return {"results": answer["results"]}

    def propose(self, body: dict[str, Any]) -> dict[str, Any] | int:
        if body.get("jobId") != JOB_ID:
            return 409
        with self._lock:
            self.proposals.append({"name": body["name"], **body["evidence"], "values": body["values"]})
            number = len(self.proposals)
        return {
            "outcome": "proposed",
            "proposalId": f"proposal-{number:08x}",
            "buildingId": None,
            "values": [{"key": value["key"], "outcome": "held"} for value in body["values"]],
        }

    def finish(self, body: dict[str, Any]) -> dict[str, Any] | int:
        if body.get("jobId") != JOB_ID:
            return 409
        self.finish_body = body
        return {"status": "ready"}


MOVED_OPERATIONS = {
    "project-intake-reading-needs": "needs",
    "project-intake-reading-record": "record",
    "project-intake-reading-withdraw": "withdraw",
    "project-intake-reading-propose": "propose",
}


class FakeIntakeRoute:
    def __init__(self, **answers: Any) -> None:
        self.answers = {"progress": {"filesOpened": 1}, "finish": {"status": "ready"}, **answers}
        self.requests: list[urllib.request.Request] = []
        self.seen: list[dict[str, Any]] = []
        self.internal: list[dict[str, Any]] = []
        self.door: list[tuple[str, dict[str, Any]]] = []

    def bodies(self, op: str | None = None) -> list[dict[str, Any]]:
        return [body for body in self.seen if op is None or body["op"] == op]

    def __call__(self, request: urllib.request.Request, timeout: float) -> Any:
        self.requests.append(request)
        if "/api/mcp" in request.full_url:
            return self._door(request)
        body = json.loads(request.data)
        self.seen.append(body)
        self.internal.append(body)
        answer = self._answer(body["op"], body)
        if isinstance(answer, int):
            error = json.dumps({"error": "stale-reading" if answer == 409 else "nope"}).encode()
            raise urllib.error.HTTPError(request.full_url, answer, "refused", {}, io.BytesIO(error))
        return _response(answer)

    def _answer(self, op: str, payload: dict[str, Any]) -> Any:
        answer = self.answers[op]
        if callable(answer):
            answer = answer(payload)
        if isinstance(answer, BaseException):
            raise answer
        return answer

    def _door(self, request: urllib.request.Request) -> Any:
        message = json.loads(request.data)
        sent = message["params"]["arguments"]
        arguments = as_route_call(sent)
        if arguments["name"] == sent["name"]:
            raise KeyError(f"{sent['name']} is a route; the door takes the merged operation and its value")
        op = MOVED_OPERATIONS[arguments["name"]]
        self.door.append((arguments["name"], {k: v for k, v in sent["input"].items() if k not in _VALUE_WORDS}))
        payload = {**arguments["input"].get("query", {}), **arguments["input"].get("body", {})}
        self.seen.append({"op": op, **payload})
        answer = self._answer(op, payload)
        if isinstance(answer, int):
            details = {"reason": "stale-reading"} if answer == 409 else None
            problem = {"status": answer, "code": "CONFLICT" if answer == 409 else "HTTP", "details": details}
            text = [{"type": "text", "text": "refused"}]
            result = {"isError": True, "content": text, "structuredContent": {"problem": problem}}
        else:
            result = {"content": [{"type": "text", "text": "ok"}], "structuredContent": answer}
        return _response({"jsonrpc": "2.0", "id": 1, "result": result})


def _response(answer: Any) -> Any:
    response = MagicMock()
    response.__enter__.return_value.read.return_value = json.dumps(answer).encode("utf-8")
    return response

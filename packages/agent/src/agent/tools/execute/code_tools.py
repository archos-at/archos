from __future__ import annotations

import json
import logging
import re
from collections import Counter
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from pydantic import ValidationError

from agent.common import nested_calls
from agent.common.client_tools import KNOWN_CLIENT_TOOLS
from agent.common.tool_declaration import after_the_run
from agent.common.tool_declaration import model_tool_name
from agent.common.tool_declaration import not_script_callable
from agent.tools.documents.draft_store import get_draft_store
from agent.tools.documents.scratch import read_scratch
from agent.tools.workspace.client import run_proposals_left

logger = logging.getLogger(__name__)


DEFERRED_ANSWER = "Done once this run has ended and its files are kept; the run's report says how it went."

MAX_ERROR_CHARS = 1_000

MAX_LISTED = 40

_DATA_LINE = re.compile(r"Full result \([^)]*\) at (/large_tool_results/\S+\.json)")

RUN_PROPOSAL_CAP = 20

_PROPOSAL = re.compile(r"Proposal ([0-9a-f-]{36}): (.+?)\.?$", re.MULTILINE)


@dataclass(frozen=True)
class RunProposal:
    tool: str
    proposal_id: str
    summary: str


def callable_tools(tools: list[Any]) -> dict[str, Any]:
    refused = not_script_callable() | KNOWN_CLIENT_TOOLS
    return {tool.name: tool for tool in tools if getattr(tool, "name", "") and tool.name not in refused}


def _text(output: Any) -> str:
    if isinstance(output, str):
        return output
    content = getattr(output, "content", output)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(part.get("text", "")) if isinstance(part, dict) else str(part) for part in content)
    return json.dumps(content, ensure_ascii=False, default=str)


def _failed(message: str) -> dict[str, Any]:
    return {"ok": False, "error": message[:MAX_ERROR_CHARS]}


@dataclass
class CodeTools:
    tools: dict[str, Any]
    conversation_id: str
    calls: list[str] = field(default_factory=list)
    failures: int = 0
    proposals: list[RunProposal] = field(default_factory=list)
    deferred: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)
    errors: list[tuple[str, str]] = field(default_factory=list)
    in_flight: int = 0

    @property
    def names(self) -> list[str]:
        return sorted(self.tools)

    async def call(self, name: str, args: Any) -> dict[str, Any]:
        name = model_tool_name(name)
        self.calls.append(name)
        answer = await self._call(name, args)
        if not answer["ok"]:
            self.failures += 1
            self.errors.append((name, answer["error"]))
        return answer

    async def _call(self, name: str, args: Any) -> dict[str, Any]:
        tool = self.tools.get(name)
        if tool is None:
            return _failed(f"no tool {name} in this run")
        if not isinstance(args, dict):
            return _failed("the arguments must be an object of the tool's fields")
        refusal = nested_calls.refusal_of(name, args)
        if refusal is not None:
            return _failed(refusal)
        if name in after_the_run():
            self.deferred.append((name, dict(args)))
            return {"ok": True, "value": {"text": DEFERRED_ANSWER, "data": None}}
        return await self._invoke(name, tool, args)

    async def _invoke(self, name: str, tool: Any, args: dict[str, Any]) -> dict[str, Any]:
        call = {"type": "tool_call", "id": f"run-{len(self.calls)}", "name": name, "args": args}
        budget = run_proposals_left.set(RUN_PROPOSAL_CAP - len(self.proposals) - self.in_flight)
        self.in_flight += 1
        try:
            output = await tool.ainvoke(call)
        except ValidationError as exc:
            return _failed(f"invalid arguments: {exc}")
        except Exception as exc:
            logger.warning("execute: the tool %s failed when called from a run", name, exc_info=True)
            return _failed(f"the tool failed: {exc}")
        finally:
            self.in_flight -= 1
            run_proposals_left.reset(budget)
        if getattr(output, "status", None) == "error":
            return _failed(_text(output))
        grounded = await nested_calls.ground(name, _text(output), getattr(output, "artifact", None), args)
        text = grounded.text
        self.sources.extend(key for key in grounded.sources if key and key not in self.sources)
        self._note_proposals(name, text)
        return {"ok": True, "value": {"text": text, "data": await self._data(text)}}

    def _note_proposals(self, tool: str, text: str) -> None:
        known = {proposal.proposal_id for proposal in self.proposals}
        for proposal_id, summary in _PROPOSAL.findall(text):
            if proposal_id not in known:
                known.add(proposal_id)
                self.proposals.append(RunProposal(tool, proposal_id, summary.strip()))

    async def _data(self, text: str) -> Any:
        match = _DATA_LINE.search(text)
        if match is None:
            return None
        body = await read_scratch(await get_draft_store(), self.conversation_id, match.group(1))
        return json.loads(body) if body is not None else None

    async def after_the_run(self) -> list[str]:
        lines: list[str] = []
        for name, args in self.deferred:
            answer = await self._invoke(name, self.tools[name], args)
            text = answer["value"]["text"] if answer["ok"] else f"Error: {answer['error']}"
            lines.append(f"{name}: {text}")
        self.deferred.clear()
        return lines

    def summary(self) -> str:
        counts = Counter(self.calls)
        called = ", ".join(f"{name} ×{count}" if count > 1 else name for name, count in sorted(counts.items()))
        failed = f", {self.failures} refused" if self.failures else ""
        return f"tools called: {len(self.calls)} ({called}{failed})"

    def failed(self) -> list[str]:
        if not self.errors:
            return []
        shown = self.errors[:MAX_LISTED]
        more = len(self.errors) - len(shown)
        return [
            "calls that failed (the script saw each as a thrown error):",
            *(f"- {name}: {error}" for name, error in shown),
            *([f"- … and {more} more"] if more else []),
        ]

    def cited(self) -> list[str]:
        if not self.sources:
            return ["sources this run registered: 0. Nothing it read can be cited."] if self.calls else []
        shown = self.sources[:MAX_LISTED]
        more = len(self.sources) - len(shown)
        return [
            f"sources this run registered: {len(self.sources)}. Cite each by its id as you would after a direct call; "
            "a passage the value does not show, read before you rely on it.",
            *(f"- {key}" for key in shown),
            *([f"- … and {more} more"] if more else []),
        ]

    def proposed(self) -> list[str]:
        if not self.proposals:
            return []
        head = (
            f"proposed by this run, nothing changed until the person accepts: {len(self.proposals)}. "
            "Name every one in the answer; they are shown as cards to accept."
        )
        return [head, *(f"- {proposal.summary} ({proposal.tool})" for proposal in self.proposals)]

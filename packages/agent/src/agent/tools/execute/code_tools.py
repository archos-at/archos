from __future__ import annotations

import json
import logging
import uuid
from collections import Counter
from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace
from typing import Any

from pydantic import ValidationError

from agent.common import nested_calls
from agent.common.action_rows import capturing_settled_rows
from agent.common.client_tools import KNOWN_CLIENT_TOOLS
from agent.common.tool_declaration import after_the_run
from agent.common.tool_declaration import model_tool_name
from agent.common.tool_declaration import not_script_callable
from agent.common.tool_facts import Proposed
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import facts_from_artifact
from agent.common.tool_facts import with_facts
from agent.tools.documents.draft_store import get_draft_store
from agent.tools.documents.scratch import read_scratch
from agent.tools.workspace.client import ERROR_PREFIX
from agent.tools.workspace.client import RUN_PROPOSAL_CAP
from agent.tools.workspace.client import current_run_id
from agent.tools.workspace.client import run_proposals_left

from .shown import CallAnswer

logger = logging.getLogger(__name__)


DEFERRED_ANSWER = "Done once this run has ended and its files are kept; the run's report says how it went."

MAX_EXCEPTION_CHARS = 1_000

DOOR_CALL = "call_operation"

EXPLAINING_TOOLS = frozenset({"search_operations"})

EXPLAINING_OPERATIONS = frozenset({"describe-operation"})

MAX_LISTED = 40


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
    return {"ok": False, "error": message.removeprefix(ERROR_PREFIX)}


def _call_label(name: str, args: Any) -> str:
    operation = args.get("name") if name == DOOR_CALL and isinstance(args, dict) else None
    return f"{name} {operation}" if operation else name


def _explains_an_input(name: str, args: dict[str, Any]) -> bool:
    return name in EXPLAINING_TOOLS or (name == DOOR_CALL and args.get("name") in EXPLAINING_OPERATIONS)


@dataclass
class CodeTools:
    tools: dict[str, Any]
    conversation_id: str
    calls: list[str] = field(default_factory=list)
    failures: int = 0
    proposals: list[RunProposal] = field(default_factory=list)
    deferred: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)
    errors: Counter[tuple[str, str]] = field(default_factory=Counter)
    answers: list[CallAnswer] = field(default_factory=list)
    run_id: str = field(default_factory=lambda: uuid.uuid4().hex)

    @property
    def names(self) -> list[str]:
        return sorted(self.tools)

    async def call(self, name: str, args: Any) -> dict[str, Any]:
        name = model_tool_name(name)
        self.calls.append(name)
        answer = await self._call(name, args)
        call = _call_label(name, args)
        if answer["ok"]:
            self.answers.append(CallAnswer(call, answer["value"]["text"], whole=_explains_an_input(name, args)))
        else:
            self.failures += 1
            self.errors[call, answer["error"]] += 1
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
        budget = run_proposals_left.set(RUN_PROPOSAL_CAP - len(self.proposals))
        run = current_run_id.set(self.run_id)
        try:
            with collecting_facts() as facts, capturing_settled_rows() as rows:
                output = await tool.ainvoke(call)
        except ValidationError as exc:
            return _failed(f"invalid arguments: {exc}")
        except Exception as exc:
            logger.warning("execute: the tool %s failed when called from a run", name, exc_info=True)
            return _failed(f"the tool failed: {str(exc)[:MAX_EXCEPTION_CHARS]}")
        finally:
            current_run_id.reset(run)
            run_proposals_left.reset(budget)
        if getattr(output, "status", None) == "error":
            return _failed(_text(output))
        shown_to_the_model = replace(facts, looked_at=[])
        artifact = with_facts(getattr(output, "artifact", None), shown_to_the_model)
        grounded = await nested_calls.ground(name, _text(output), artifact, args)
        if rows and rows[-1]["status"] == "error":
            return _failed(grounded.text)
        stated = facts_from_artifact(grounded.artifact)
        self.sources.extend(key for key in grounded.sources if key and key not in self.sources)
        self._note_proposal(name, stated.proposed)
        return {"ok": True, "value": {"text": grounded.text, "data": await self._data(stated.data_path)}}

    def _note_proposal(self, tool: str, proposed: Proposed | None) -> None:
        if proposed is None or proposed.proposal_id is None:
            return
        if proposed.proposal_id not in {proposal.proposal_id for proposal in self.proposals}:
            self.proposals.append(RunProposal(tool, proposed.proposal_id, proposed.summary.strip().rstrip(".")))

    async def _data(self, path: str | None) -> Any:
        if path is None:
            return None
        body = await read_scratch(await get_draft_store(), self.conversation_id, path)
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
        shown = list(self.errors.items())[:MAX_LISTED]
        more = len(self.errors) - len(shown)
        return [
            "calls that failed (the script saw each as a thrown error):",
            *(f"- {call}{f' ×{count}' if count > 1 else ''}: {error}" for (call, error), count in shown),
            *([f"- … and {more} more"] if more else []),
        ]

    def readable(self) -> list[CallAnswer]:
        return [*self.answers, *(CallAnswer(call, error, whole=True) for call, error in self.errors)]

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

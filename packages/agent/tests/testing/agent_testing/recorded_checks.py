from __future__ import annotations

import json
import re
from types import SimpleNamespace
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.citations.entries import SourceEntry
from agent.common.claim_judge import Evidence
from agent.common.grounding_block import GroundingHit
from agent.common.quoted_lines import passage_labels
from agent.common.settled_row import SettledRow
from agent.common.source_records import SourceRevision
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import with_facts
from agent.core.answer_check import Answered
from agent.core.answer_check import evidence_for
from agent_testing.claim_judge_stub import REPO_ROOT

RECORDED_CHECKS = REPO_ROOT / "tests" / "fixtures" / "answer_check" / "recorded_checks_2026-12.json"


def recorded_checks() -> dict[str, dict[str, Any]]:
    return {case["id"]: case for case in json.loads(RECORDED_CHECKS.read_text(encoding="utf-8"))["cases"]}


def recorded_reply(case: dict[str, Any]) -> str:
    return json.dumps({"findings": case["recorded_findings"], "open_points": []}, ensure_ascii=False)


def quoted_passage(lookup: str, number: int) -> str:
    start = next(label.end() for label in passage_labels(lookup) if label.group(1) == str(number))
    lines = lookup[start:].split("\n")[1:]
    ends = next((at for at, line in enumerate(lines) if not line.startswith(">")), len(lines))
    return "\n".join(re.sub(r"^> ?", "", line) for line in lines[:ends])


def _hit(source: dict[str, Any], body: str) -> GroundingHit:
    revision = source.get("revision")
    return GroundingHit(
        citation_key=source["label"],
        file_name=source["label"],
        page=None,
        shelf=None,
        collection=None,
        doc_class=None,
        display_title=source["title"],
        folder_path=None,
        clause=None,
        score=1.0,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=source["status_note"],
        body=body,
        revision=SourceRevision(**revision) if revision else None,
    )


def _door_call(call_id: str, name: str, given: dict[str, Any], text: str, facts: ToolFacts) -> list[Any]:
    asked = {"id": call_id, "name": "call_operation", "args": {"name": name, "input": given}}
    return [
        AIMessage(content="", tool_calls=[asked]),
        ToolMessage(content=text, tool_call_id=call_id, name="call_operation", artifact=with_facts(None, facts)),
    ]


def recorded_evidence(case: dict[str, Any]) -> Evidence:
    passages = [
        (source["number"], source["label"], quoted_passage(case["lookups"][source["lookup"]], source["passage"]))
        for source in case["cited"]
    ]
    turn: list[Any] = [HumanMessage(case["question"])]
    for at, lookup in enumerate(case["lookups"]):
        hits = [
            _hit(source, quoted_passage(lookup, source["passage"]))
            for source in case["cited"]
            if source["lookup"] == at
        ]
        turn += _door_call(f"lookup-{at}", "law-lookup", {}, lookup, ToolFacts(from_door=True, hits=hits))
    for at, call in enumerate(case["calls"]):
        failure = call.get("failure")
        settled = SettledRow("error", failure) if failure else SettledRow("ok")
        facts = ToolFacts(from_door=True, evidence=call.get("evidence", ""), settled=settled)
        turn += _door_call(f"call-{at}", call["name"], call["input"], call.get("refused", "Read."), facts)
    cited = [
        SimpleNamespace(number=number, entry=SourceEntry(citation_key=label, chunk_text=text))
        for number, label, text in passages
    ]
    inventory = "\n".join(["Documents of this project:", *(f"- {name}" for name in case["documents"])])
    return evidence_for(
        Answered(turn, case["answer"], cited, [], [], [], turn), [inventory] if case["documents"] else []
    )

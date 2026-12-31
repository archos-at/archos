from __future__ import annotations

import re
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from langchain_core.messages import ToolMessage

from agent.citations.entries import SourceEntry
from agent.citations.entries import is_look_place
from agent.citations.quote_matching import MIN_QUOTE_LEN
from agent.citations.quote_matching import QUOTE_MATCH_THRESHOLD
from agent.citations.quote_matching import UnverifiedQuote
from agent.citations.quote_verification import _answer_body_before_sources
from agent.citations.quote_verification import _quoted_spans
from agent.common import content_to_text
from agent.common.claim_judge import Evidence
from agent.common.claim_judge import JudgeFn
from agent.common.claim_judge import Passage
from agent.common.grounding_block import GroundingHit
from agent.common.message_utils import turn_question
from agent.common.message_utils import turn_question_index
from agent.common.quoted_lines import one_line
from agent.common.source_records import SourceRevision
from agent.common.tool_facts import hits_from_artifact
from agent.common.tool_facts import looked_at_of
from agent.common.workspace_records import WorkspaceRecord
from agent.common.workspace_records import records_from_messages
from agent.common.workspace_records import refused_calls
from agent.core.markers import Gate

_REFERENCES_SECTION_RE = re.compile(
    r"\n\s*(?:\*\*(?:References|Sources|Quellen):?\*\*|#{2,3}\s+(?:References|Sources|Quellen))\s*(?:\n|$)",
    re.IGNORECASE,
)

LOOKUP_NOTES_BUDGET_CHARS = 9_000
MAX_REFUSED_CALLS = 12

_REFERENCE_LINE_RE = re.compile(r"^\s*$|\[\d+\]|<?https?://")


def prose_without_references(content: str) -> str:
    if not isinstance(content, str):
        return ""
    for match in reversed(list(_REFERENCES_SECTION_RE.finditer(content))):
        tail = content[match.end() :]
        if all(_REFERENCE_LINE_RE.search(line) for line in tail.splitlines()):
            return content[: match.start()]
    return content


@dataclass(frozen=True)
class Answered:
    messages: Sequence[Any]
    content: str
    cited: Sequence[Any]
    registered: Sequence[SourceEntry]
    quote_stamps: Sequence[dict[str, Any]]
    unverified_quotes: Sequence[UnverifiedQuote]
    turn: Sequence[Any]
    measured_values: Sequence[str] = ()
    readings: Sequence[str] = ()


CHECKED_CONTEXT = (
    "project_context",
    "office_memory",
    "project_memory",
    "recalled_memory",
    "decision_log",
    "proposal_decisions",
    "review_decisions",
    "conversation_run",
    "folder_descriptions",
    "office_folder_descriptions",
    "office_standards",
    "workspace_block",
)


def turn_check_context(state: Any) -> tuple[str, ...]:
    from agent.common.law_gate import turn_building_law_block
    from agent.knowledge.inventory import in_scope_shelves_from_context
    from agent.knowledge.inventory import render_inventory_block

    documents = [doc.model_dump() for doc in (getattr(state, "available_documents", None) or [])]
    inventory = render_inventory_block(documents, in_scope_shelves=in_scope_shelves_from_context() or None)
    context = tuple(getattr(state, name, None) for name in CHECKED_CONTEXT)
    parts = (*context, inventory, turn_building_law_block())
    return tuple(part for part in parts if part)


def answer_judge(llm: Any) -> JudgeFn | None:
    from agent.common.claim_judge import llm_judge
    from agent.common.model_overrides import AgentGroup
    from agent.stages.runner import resolve_group_llm

    resolved = resolve_group_llm(llm, AgentGroup.SMALL, label="answer check")
    return llm_judge(resolved) if resolved is not None else None


def quoted_spans(answer_text: str) -> list[str]:
    return [inner for _, inner, _ in _quoted_spans(_answer_body_before_sources(answer_text), MIN_QUOTE_LEN)]


def _question(messages: Sequence[Any]) -> str:
    human = turn_question(messages)
    return content_to_text(human.content) if human is not None else ""


def _passages(answered: Answered) -> list[Passage]:
    passages: list[Passage] = []
    seen: set[tuple[str, str]] = set()
    cited = [(f"[{s.number}] {s.entry.citation_key}", s.entry, True) for s in answered.cited if s.number is not None]
    for label, entry, is_cited in [*cited, *((e.citation_key, e, False) for e in answered.registered)]:
        key = (entry.citation_key, entry.chunk_text or "")
        if entry.chunk_text and key not in seen and not is_look_place(entry):
            seen.add(key)
            passages.append(Passage(label, entry.chunk_text, is_cited))
    return passages


def _version_said(revision: SourceRevision) -> str:
    dated = [f"version of {revision.date}"] if revision.date else []
    if (said := revision.in_force_said) is not None:
        dated.append(f"{'in force' if said.in_force else 'not in force'} on {said.on}, the day of the lookup")
    return ", ".join(dated)


def _standing(hit: GroundingHit) -> Iterator[str]:
    if hit.status_note:
        yield f"{one_line(hit.display_title)}: {one_line(hit.status_note)}"
    if hit.revision is not None and (said := _version_said(hit.revision)):
        yield one_line(f"{hit.citation_key}: {said}")


def lookup_notes(messages: Sequence[Any]) -> list[str]:
    read = [hit for m in messages if isinstance(m, ToolMessage) for hit in hits_from_artifact(m.artifact) or ()]
    notes: list[str] = []
    left = LOOKUP_NOTES_BUDGET_CHARS
    for note in dict.fromkeys(note for hit in read for note in _standing(hit)):
        if len(note) <= left:
            notes.append(note)
            left -= len(note)
    return notes


def pages_looked_at(messages: Sequence[Any]) -> list[str]:
    seen = (page for m in messages if isinstance(m, ToolMessage) for page in looked_at_of(m))
    return list(dict.fromkeys(seen))


def _with_input(asked: str, text: str) -> str:
    return f"{asked} -> {text}" if asked else text


def _record_line(record: WorkspaceRecord) -> str:
    return f"{record.operation} ({record.outcome}): {_with_input(record.asked, record.text)}"


def _earlier_records(messages: Sequence[Any]) -> list[str]:
    before = messages[: turn_question_index(messages) or 0]
    return [_record_line(record) for record in records_from_messages(before) if record.outcome == "read"]


def evidence_for(answered: Answered, context: Sequence[str] = (), reason: str | None = None) -> Evidence:
    passages = _passages(answered)
    not_found = [q.quote for q in answered.unverified_quotes if q.best_coverage < QUOTE_MATCH_THRESHOLD]
    not_found += [stamp["text"] for stamp in answered.quote_stamps if stamp.get("status") == "not_found"]
    found = [stamp["text"] for stamp in answered.quote_stamps if stamp.get("status") == "verbatim"]
    if passages:
        found += [quote for quote in quoted_spans(answered.content) if quote not in not_found]
    found_in_turn = records_from_messages(answered.turn)
    said = [(record.outcome, _record_line(record)) for record in found_in_turn]
    refused = [f"{call.operation}: {_with_input(call.asked, call.reason)}" for call in refused_calls(answered.turn)]
    return Evidence(
        question=_question(answered.messages),
        answer=prose_without_references(answered.content),
        confidence_reason=reason or "",
        passages=passages,
        records=[text for outcome, text in said if outcome == "read"],
        earlier_records=_earlier_records(answered.messages),
        offers=[text for outcome, text in said if outcome == "proposed"],
        refused_calls=refused[-MAX_REFUSED_CALLS:],
        lookup_notes=lookup_notes(answered.turn),
        context=list(context),
        pages_looked_at=pages_looked_at(answered.turn),
        measurements=[value for value in answered.measured_values if value],
        readings=[*answered.readings, *(f"[{s.number}] {s.entry.read}" for s in answered.cited if s.entry.read)],
        quotes_found=found,
        quotes_not_found=not_found,
    )


@dataclass(frozen=True)
class PendingCheck:
    evidence: Evidence
    judge: JudgeFn | None
    gates: tuple[Gate, ...] = ()

from __future__ import annotations

import logging
from collections.abc import Iterable
from collections.abc import Iterator
from collections.abc import Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import asdict
from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace
from typing import Any

from agent.common.grounding_block import GroundingHit
from agent.common.settled_row import SettledRow
from agent.common.settled_row import noting_settled_rows

logger = logging.getLogger(__name__)

ARTIFACT_KEY = "citations"

FACTS_KEY = "facts"

SETTLED_KEY = "settled"

_BESIDE_THE_FACTS = ("hits", "plan", "settled")

EVIDENCE_MAX_CHARS = 12_000

MAX_ELEMENTS = 2_000


@dataclass(frozen=True)
class Proposed:
    summary: str
    proposal_id: str | None = None


@dataclass
class ToolFacts:
    from_door: bool = False
    hits: list[GroundingHit] = field(default_factory=list)
    evidence: str = ""
    proposed: Proposed | None = None
    data_path: str | None = None
    elements: list[str] = field(default_factory=list)
    measured: bool = False
    collections: list[str] = field(default_factory=list)
    plan: dict[str, Any] | None = None
    settled: SettledRow | None = None


_collected: ContextVar[ToolFacts | None] = ContextVar("tool_facts", default=None)


@contextmanager
def collecting_facts() -> Iterator[ToolFacts]:
    facts = ToolFacts()
    token = _collected.set(facts)
    with noting_settled_rows() as rows:
        try:
            yield facts
        finally:
            _collected.reset(token)
            facts.settled = rows[-1] if rows else None


def noted_facts() -> ToolFacts:
    return _collected.get() or ToolFacts()


def note_citations(hits: Iterable[GroundingHit]) -> None:
    noted_facts().hits.extend(hits)


def note_evidence(text: str) -> str:
    noted_facts().evidence = text.strip()[:EVIDENCE_MAX_CHARS]
    return text


def note_plan(plan: dict[str, Any] | None) -> None:
    noted_facts().plan = plan


def note_proposed(summary: str, proposal_id: str | None = None) -> str:
    noted_facts().proposed = Proposed(summary, proposal_id)
    return summary


def citations_artifact(hits: Iterable[GroundingHit]) -> dict[str, Any] | None:
    dumped = [hit.model_dump(mode="json") for hit in hits]
    return {ARTIFACT_KEY: dumped} if dumped else None


def with_facts(artifact: Any, facts: ToolFacts) -> Any:
    if facts == ToolFacts():
        return artifact
    kept = replace(facts, hits=[], plan=None, settled=None)
    stated = {key: value for key, value in asdict(kept).items() if key not in _BESIDE_THE_FACTS}
    carried = artifact if isinstance(artifact, Mapping) else {}
    cited = {ARTIFACT_KEY: list(facts.hits)} if facts.from_door else {}
    settled = {SETTLED_KEY: asdict(facts.settled)} if facts.settled is not None else {}
    return {**carried, **cited, **settled, FACTS_KEY: stated}


def without_citations(artifact: Any) -> Any:
    if facts_from_artifact(artifact).from_door:
        return {key: value for key, value in artifact.items() if key != ARTIFACT_KEY}
    return artifact


def facts_from_artifact(artifact: Any) -> ToolFacts:
    stated = artifact.get(FACTS_KEY) if isinstance(artifact, Mapping) else None
    if not isinstance(stated, Mapping):
        return ToolFacts()
    proposed = stated.get("proposed")
    return ToolFacts(**{**stated, "proposed": Proposed(**proposed) if proposed else None})


def facts_of(message: Any) -> ToolFacts:
    return facts_from_artifact(getattr(message, "artifact", None))


def settled_row_of(message: Any) -> SettledRow | None:
    artifact = getattr(message, "artifact", None)
    stated = artifact.get(SETTLED_KEY) if isinstance(artifact, Mapping) else None
    return SettledRow(stated.get("status"), stated.get("failure")) if isinstance(stated, Mapping) else None


def hits_from_artifact(artifact: Any) -> list[GroundingHit] | None:
    if not isinstance(artifact, Mapping) or not isinstance(artifact.get(ARTIFACT_KEY), list):
        return None
    hits: list[GroundingHit] = []
    for item in artifact[ARTIFACT_KEY]:
        try:
            hits.append(item if isinstance(item, GroundingHit) else GroundingHit.model_validate(item))
        except ValueError:
            logger.warning("A citation record on a tool result did not validate", exc_info=True)
    return hits

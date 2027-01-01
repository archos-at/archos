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

AWAITED_KEY = "awaited"

PERSON_ASKED_KEY = "person_asked"

LINKS_KEY = "links"

FILE_LINKS_KEY = "file_links"

FILE_ACCESS_KEY = "file_access"

LOOKED_AT_KEY = "looked_at"

_BESIDE_THE_FACTS = (
    "hits",
    "plan",
    "settled",
    "awaited",
    "person_asked",
    "links",
    "file_links",
    "file_access",
    "looked_at",
)

EVIDENCE_MAX_CHARS = 12_000

LOOKED_MAX_CHARS = 2_000

MAX_ELEMENTS = 2_000


@dataclass(frozen=True)
class Proposed:
    summary: str
    proposal_id: str | None = None


@dataclass(frozen=True)
class Awaited:
    proposal_id: str
    operation: str
    summary: str
    given: dict[str, Any] = field(default_factory=dict)


@dataclass
class ToolFacts:
    from_door: bool = False
    hits: list[GroundingHit] = field(default_factory=list)
    evidence: str = ""
    proposed: Proposed | None = None
    awaited: Awaited | None = None
    person_asked: bool = False
    data_path: str | None = None
    elements: list[str] = field(default_factory=list)
    measured: bool = False
    collections: list[str] = field(default_factory=list)
    plan: dict[str, Any] | None = None
    settled: SettledRow | None = None
    links: list[str] = field(default_factory=list)
    file_links: list[str] = field(default_factory=list)
    file_access: list[tuple[str, str]] = field(default_factory=list)
    looked_at: list[str] = field(default_factory=list)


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


def note_looked_at(document: str, page: int, beside: str) -> None:
    line = f"{document}, page {page} -> {beside.strip()}"
    noted_facts().looked_at.append(line[:LOOKED_MAX_CHARS])


def note_plan(plan: dict[str, Any] | None) -> None:
    noted_facts().plan = plan


def note_proposed(summary: str, proposal_id: str | None = None) -> str:
    noted_facts().proposed = Proposed(summary, proposal_id)
    return summary


def note_links(urls: Iterable[str]) -> None:
    noted_facts().links.extend(urls)


def note_file_links(urls: Iterable[str]) -> None:
    noted_facts().file_links.extend(urls)


def note_awaited(call: Awaited) -> None:
    noted_facts().awaited = call


def citations_artifact(hits: Iterable[GroundingHit]) -> dict[str, Any] | None:
    dumped = [hit.model_dump(mode="json") for hit in hits]
    return {ARTIFACT_KEY: dumped} if dumped else None


def with_facts(artifact: Any, facts: ToolFacts) -> Any:
    if facts == ToolFacts():
        return artifact
    kept = replace(facts, hits=[], plan=None, settled=None, awaited=None)
    stated = {key: value for key, value in asdict(kept).items() if key not in _BESIDE_THE_FACTS}
    carried = artifact if isinstance(artifact, Mapping) else {}
    cited = {ARTIFACT_KEY: list(facts.hits)} if facts.from_door else {}
    settled = {SETTLED_KEY: asdict(facts.settled)} if facts.settled is not None else {}
    awaited = {AWAITED_KEY: asdict(facts.awaited)} if facts.awaited is not None else {}
    asked = {PERSON_ASKED_KEY: True} if facts.person_asked else {}
    links = {LINKS_KEY: list(facts.links)} if facts.links else {}
    files = {FILE_LINKS_KEY: list(facts.file_links)} if facts.file_links else {}
    access = {FILE_ACCESS_KEY: [list(tried) for tried in facts.file_access]} if facts.file_access else {}
    looked = {LOOKED_AT_KEY: list(facts.looked_at)} if facts.looked_at else {}
    beside = {**cited, **settled, **awaited, **asked, **links, **files, **access, **looked}
    return {**carried, **beside, FACTS_KEY: stated}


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


def _beside_the_facts(message: Any, key: str) -> Any:
    artifact = getattr(message, "artifact", None)
    return artifact.get(key) if isinstance(artifact, Mapping) else None


def awaited_call_of(message: Any) -> Awaited | None:
    stated = _beside_the_facts(message, AWAITED_KEY)
    return Awaited(**stated) if isinstance(stated, Mapping) else None


def person_was_asked(message: Any) -> bool:
    return _beside_the_facts(message, PERSON_ASKED_KEY) is True


def _urls_beside(message: Any, key: str) -> list[str]:
    stated = _beside_the_facts(message, key)
    return [url for url in stated if isinstance(url, str)] if isinstance(stated, list) else []


def links_of(message: Any) -> list[str]:
    return _urls_beside(message, LINKS_KEY)


def file_links_of(message: Any) -> list[str]:
    return _urls_beside(message, FILE_LINKS_KEY)


def looked_at_of(message: Any) -> list[str]:
    stated = _beside_the_facts(message, LOOKED_AT_KEY)
    return [page for page in stated if isinstance(page, str)] if isinstance(stated, list) else []


def file_access_of(message: Any) -> list[tuple[str, str]]:
    stated = _beside_the_facts(message, FILE_ACCESS_KEY)
    return [(str(name), str(reason)) for name, reason in stated] if isinstance(stated, list) else []


def settled_row_of(message: Any) -> SettledRow | None:
    stated = _beside_the_facts(message, SETTLED_KEY)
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

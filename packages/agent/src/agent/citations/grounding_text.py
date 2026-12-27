from __future__ import annotations

import re
from dataclasses import dataclass

from agent.citations.entries import SourceEntry
from agent.citations.registry import MAX_REGIONS_PER_SOURCE
from agent.common.grounding_block import CLAUSE_WORD
from agent.common.grounding_block import DOCUMENT_HEADING_RE
from agent.common.grounding_block import PASSAGE_HEADING_RE
from agent.common.grounding_block import PROJECT_STATUS_LABELS
from agent.common.grounding_block import SourceRegion
from agent.common.passage_fence import fenced_spans
from agent.common.passage_fence import unfence
from agent.common.passage_fence import unfenced
from agent.common.source_kinds import parse_shelf

_DOCUMENT_ID_RE = re.compile(r"^Document-ID:\s*(\S+)\s*$", re.MULTILINE)

_VERSION_RE = re.compile(
    r"^Fassung:\s*(?:v(\d+)\s+\(version_id\s+([^\s,)]+)(?:,\s*)?|as last indexed\s+\()"
    r"(?:content hash\s+([^\s)]+))?\)\s*$",
    re.MULTILINE,
)

_COLLECTION_RE = re.compile(r"^Collection:\s*(.+)$", re.MULTILINE)

_SHELF_RE = re.compile(r"^Shelf:\s*(.+)$", re.MULTILINE)

_DOC_CLASS_RE = re.compile(r"^Dokumentart:\s*(.+)$", re.MULTILINE)

_FORMAT_RE = re.compile(r"^Format:\s*(.+)$", re.MULTILINE)

_PROVENANCE_RE = re.compile(r"^Herkunft:\s*(.+)$", re.MULTILINE)

_PROJECT_RE = re.compile(r"^Projekt:\s*(.+?)\s+—\s+(\S+)\s+\(project_id\s+([^\s)]+)\)\s*$", re.MULTILINE)

_FEDERAL_STATE_RE = re.compile(r"^Bundesland:\s*(.+?)\s*$", re.MULTILINE)

_REGION_RE = re.compile(r"^Region:\s*\[([^\]]+)\]\s*(?:„(.*?)“)?\s*$", re.MULTILINE)

_PAGE_PART_RE = re.compile(r"p\. \d+(?:–\d+)?")

_TRUNCATED_SUFFIX_RE = re.compile(r"\s*\.\.\.\s*\[truncated\]\s*$")

_CONTENT_TYPES = frozenset({"table", "chart", "image", "drawing"})


@dataclass(frozen=True)
class PrintedPassage:
    title: str | None
    facts: str
    citation_key: str
    clause: str | None
    place: str
    body: str


def printed_passages(content: str) -> list[PrintedPassage]:
    headings = list(unfenced(PASSAGE_HEADING_RE, content))
    documents = list(unfenced(DOCUMENT_HEADING_RE, content))
    ends = [heading.start() for heading in headings][1:] + [len(content)]
    stated: dict[str, str] = {}
    printed: list[PrintedPassage] = []
    for heading, end in zip(headings, ends, strict=False):
        document = next((found for found in reversed(documents) if found.start() < heading.start()), None)
        title = document.group(1).strip() if document else None
        if document is not None and not any(document.end() < other.start() < heading.start() for other in headings):
            facts = content[document.end() : heading.start()].strip()
            stated[title or ""] = facts or stated.get(title or "", "")
        block = content[heading.end() : end]
        fence = next(iter(fenced_spans(block)), None)
        printed.append(
            PrintedPassage(
                title=title,
                facts=stated.get(title or "", ""),
                citation_key=heading.group(3).strip(),
                clause=_clause_of(heading.group(2) or ""),
                place=block[: fence[0]] if fence else "",
                body=_body_of(block[fence[0] : fence[1]]) if fence else "",
            )
        )
    return printed


def _clause_of(locus: str) -> str | None:
    parts = [part for part in locus.split(" · ") if part and not _PAGE_PART_RE.fullmatch(part)]
    if parts and parts[-1] in _CONTENT_TYPES:
        parts.pop()
    return " · ".join(parts).removeprefix(CLAUSE_WORD).strip() or None


def _body_of(fenced: str) -> str:
    return _TRUNCATED_SUFFIX_RE.sub("", unfence(fenced).strip()).strip()


def _first(pattern: re.Pattern[str], text: str) -> str | None:
    match = pattern.search(text)
    return match.group(1).strip() or None if match else None


def _doc_class(raw: str | None) -> str | None:
    key = (raw or "").split("—")[0].strip()
    if not key:
        return None
    from agent.knowledge.document_classification import canonical_doc_class

    return canonical_doc_class(key) or key


def _authored_by(raw: str | None) -> str | None:
    from agent.common.provenance import AGENT_AUTHOR
    from agent.common.source_kinds import AGENT_AUTHORED_LANE_LABEL

    return AGENT_AUTHOR if (raw or "").strip().startswith(AGENT_AUTHORED_LANE_LABEL) else None


def _version(facts: str) -> tuple[str | None, int | None, str | None]:
    match = _VERSION_RE.search(facts)
    if match is None:
        return None, None, None
    return match.group(2) or None, int(match.group(1)) if match.group(1) else None, match.group(3) or None


_PROJECT_STATUS_BY_LABEL = {label: status for status, label in PROJECT_STATUS_LABELS.items()}


def _project(facts: str) -> tuple[str | None, str | None, str | None]:
    match = _PROJECT_RE.search(facts)
    if match is None:
        return None, None, None
    return match.group(1).strip(), _PROJECT_STATUS_BY_LABEL.get(match.group(2), match.group(2)), match.group(3)


def _entry(passage: PrintedPassage, tool_name: str) -> SourceEntry:
    facts = passage.facts
    shelf = parse_shelf(_first(_SHELF_RE, facts))
    project_name, project_status, project_id = _project(facts)
    version_id, version_number, content_hash = _version(facts)
    return SourceEntry(
        citation_key=passage.citation_key,
        title=passage.title,
        source_type="knowledge_layer",
        tool_name=tool_name,
        collection=_first(_COLLECTION_RE, facts),
        shelf=str(shelf) if shelf else None,
        document_id=_first(_DOCUMENT_ID_RE, facts),
        doc_class=_doc_class(_first(_DOC_CLASS_RE, facts)),
        authored_by=_authored_by(_first(_PROVENANCE_RE, facts)),
        source_format=(_first(_FORMAT_RE, facts) or "").split("—")[0].strip() or None,
        chunk_text=passage.body or None,
        clause=passage.clause,
        project_id=project_id,
        project_name=project_name,
        project_status=project_status,
        project_federal_state_note=_first(_FEDERAL_STATE_RE, facts),
        version_id=version_id,
        version_number=version_number,
        content_hash=content_hash,
    )


def parse_knowledge_layer(content: str, tool_name: str) -> list[SourceEntry]:
    return [_entry(passage, tool_name) for passage in printed_passages(content)]


def _regions_of(place: str) -> list[SourceRegion]:
    regions: list[SourceRegion] = []
    for match in _REGION_RE.finditer(place):
        try:
            x, y, w, h = (float(part) for part in match.group(1).split(","))
        except ValueError:
            continue
        regions.append(SourceRegion(box=(x, y, round(x + w, 4), round(y + h, 4)), label=match.group(2) or None))
    return regions[:MAX_REGIONS_PER_SOURCE]


def parse_look(content: str, tool_name: str) -> list[SourceEntry]:
    entries: list[SourceEntry] = []
    for passage in printed_passages(content):
        entry = _entry(passage, tool_name)
        entry.read, entry.chunk_text = passage.body or None, None
        entry.regions = _regions_of(passage.place)
        entries.append(entry)
    return entries

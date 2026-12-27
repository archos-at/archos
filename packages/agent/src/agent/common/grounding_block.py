from __future__ import annotations

import hashlib
import logging
import re
import uuid
from collections import OrderedDict
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from contextvars import Token

from pydantic import BaseModel
from pydantic import ConfigDict

from agent.common.action_rows import current_action_call
from agent.common.licensed_text import LicenceTerms
from agent.common.licensed_text import begin_licensed_capture
from agent.common.licensed_text import end_licensed_capture
from agent.common.passage_print import printed_passages
from agent.common.provenance import AGENT_AUTHOR
from agent.common.provenance import AgentProvenance
from agent.common.quoted_lines import one_line
from agent.common.source_kinds import Shelf
from agent.common.source_records import SourceRegion
from agent.common.source_records import SourceRevision
from agent.common.source_records import SourceVersion
from agent.common.turn_status import current_retrieval_round
from agent.common.turn_status import emit_step
from agent.common.wire_steps import SourcesStep
from agent.common.wire_steps import TraceLane

logger = logging.getLogger(__name__)

PROJECT_STATUS_LABELS: dict[str, str] = {"active": "laufend", "paused": "ruhend", "closed": "abgeschlossen"}


class SourceProject(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    name: str
    status: str
    federal_state_note: str | None = None


class GroundingHit(BaseModel):
    model_config = ConfigDict(frozen=True)

    citation_key: str
    file_name: str
    page: int | None
    shelf: Shelf | None
    collection: str | None
    doc_class: str | None
    display_title: str
    folder_path: str | None
    clause: str | None
    score: float
    content_type: str
    provenance: AgentProvenance | None
    stored_image_index: int | None
    status_note: str | None
    body: str
    body_truncated: bool = False
    read_on: str | None = None
    project: SourceProject | None = None
    regions: tuple[SourceRegion, ...] = ()
    page_end: int | None = None
    source_format: str | None = None
    path: str | None = None
    licence: LicenceTerms | None = None
    work_id: str | None = None
    edition_id: str | None = None
    public_url: str | None = None
    revision: SourceRevision | None = None
    document_id: str | None = None
    version: SourceVersion | None = None
    repeated_head: int = 0
    marked_against: str | None = None
    changes_only: bool = False

    @property
    def authored_by(self) -> str | None:
        return AGENT_AUTHOR if self.provenance is not None else None


class GroundingBlock(BaseModel):
    model_config = ConfigDict(frozen=True)

    preamble: str
    degraded_banner: str
    hits: tuple[GroundingHit, ...]
    lanes: tuple[TraceLane, ...]
    tool: str
    trailer: str = ""
    coverage_gap: str | None = None


COVERAGE_GAP_LABEL = "Coverage: insufficient —"

COVERAGE_GAP_NOTE = (
    "Open a place listed here that fits before you conclude anything. If none states what was asked, say so and what "
    "you searched. That is not „Nicht geregelt“; the rule may sit in a source this search does not cover."
)


def render_grounding_block(block: GroundingBlock) -> str:
    lines: list[str] = block.preamble.split("\n") if block.preamble else []
    if block.coverage_gap:
        lines.append(f"{COVERAGE_GAP_LABEL} {one_line(block.coverage_gap).rstrip('.')}. {COVERAGE_GAP_NOTE}")
    if block.hits:
        lines.extend(printed_passages(block.hits))
    if block.trailer:
        lines.extend(["", block.trailer.strip("\n")])
    rendered = block.degraded_banner + "\n".join(lines)
    adopt_grounding_block(block, rendered)
    return rendered


def adopt_grounding_block(block: GroundingBlock, text: str) -> None:
    record_grounding_block(block, text)
    from agent.common.tool_facts import note_citations
    from agent.knowledge.restricted_use import note_collections_read

    note_citations(block.hits)
    note_collections_read(hit.collection for hit in block.hits)
    lanes = _nameable_lanes(block)
    if lanes:
        round_index = current_retrieval_round()
        step_id = f"sources:{round_index}:{block.tool}:{uuid.uuid4().hex[:8]}"
        emit_step(
            SourcesStep(
                id=step_id,
                round=round_index,
                tool=block.tool,
                lanes=lanes,
                call_id=current_action_call(),
            )
        )


def _nameable_lanes(block: GroundingBlock) -> list[TraceLane]:
    from agent.knowledge.restricted_use import may_name

    withheld = [hit.file_name for hit in block.hits if not may_name(hit.collection)]
    if not withheld:
        return list(block.lanes)
    named = {hit.file_name for hit in block.hits if may_name(hit.collection)}
    unnamed = {name for name in withheld if name not in named}
    lanes: list[TraceLane] = []
    for lane in block.lanes:
        kept = [source for source in lane.sources if source.name not in unnamed]
        if not kept:
            continue
        names = {source.name for source in lane.sources}
        dropped = sum(1 for name in withheld if name in names)
        hit_count = max(len(kept), lane.hit_count - dropped)
        lanes.append(lane.model_copy(update={"sources": kept, "hit_count": hit_count}))
    return lanes


PASSAGE_HEADING_RE = re.compile(r"^### \[(S?\d{1,5})\] (?:(.+) · )?`(.+)`[^\S\n]*$", re.MULTILINE | re.IGNORECASE)

DOCUMENT_HEADING_RE = re.compile(r"^## (.+)$", re.MULTILINE)


CLAUSE_WORD = "Punkt "


_MAX_CAPTURED_BLOCKS = 64

_captured_blocks: ContextVar[OrderedDict[str, GroundingBlock] | None] = ContextVar(
    "captured_grounding_blocks", default=None
)


def begin_grounding_capture(*, licensed_text: bool = False) -> tuple[Token, Token]:
    return _captured_blocks.set(OrderedDict()), begin_licensed_capture(text_allowed=licensed_text)


@contextmanager
def capturing_grounding_blocks() -> Iterator[None]:
    token = _captured_blocks.set(OrderedDict())
    try:
        yield
    finally:
        _captured_blocks.reset(token)


def end_grounding_capture(token: tuple[Token, Token]) -> None:
    _captured_blocks.reset(token[0])
    end_licensed_capture(token[1])


def _fingerprint(rendered_text: str) -> str:
    return hashlib.sha256(rendered_text.encode("utf-8")).hexdigest()


def record_grounding_block(block: GroundingBlock, rendered_text: str) -> None:
    try:
        captured = _captured_blocks.get()
        if captured is None:
            return
        captured[_fingerprint(rendered_text)] = block
        while len(captured) > _MAX_CAPTURED_BLOCKS:
            captured.popitem(last=False)
    except Exception:  # noqa: BLE001 (filing must never take a turn down)
        logger.debug("Grounding block not recorded", exc_info=True)


def get_grounding_block(rendered_text: str) -> GroundingBlock | None:
    captured = _captured_blocks.get()
    if not captured:
        return None
    return captured.get(_fingerprint(rendered_text))

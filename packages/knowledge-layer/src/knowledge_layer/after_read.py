from __future__ import annotations

import io
import logging
from collections.abc import Callable
from collections.abc import Sequence
from datetime import timedelta
from typing import Any
from typing import Literal

from pydantic import BaseModel

from agent.common import decisions
from agent.common.files_contract import DocumentSearchable
from agent.knowledge.document_revisions import RevisionDocument
from agent.knowledge.document_revisions import RevisionVerdict
from agent.knowledge.document_revisions import judge_revision
from agent.knowledge.document_revisions import summarize_change
from agent.knowledge.learned_revisions import Applied
from agent.knowledge.title_block import identifies_document
from knowledge_layer.revision_series import parse_revision_name
from knowledge_layer.revision_series import revision_label
from knowledge_layer.revision_series import series_key_of
from knowledge_layer.revision_suggestions import _refused_by
from knowledge_layer.revision_suggestions import dated_series

logger = logging.getLogger(__name__)

WORKFLOW = "document-after-read"
STEP = "after-read"
TIMEOUT = timedelta(minutes=5)
SCHEDULE_TIMEOUT = timedelta(hours=1)
RETRIES = 2

SHEET_SLOT = "revision:sheet_match"
SHEET_TIMEOUT_S = 10.0
PICTURE_TIMEOUT_S = 15.0
THUMBNAIL_SIDE = 768
MOST_SHEETS = 8
SHEET_THRESHOLD = 0.8
NONE = "none"

Thumbnails = Callable[[Sequence[Any]], list[bytes | None]]


class AfterRead(BaseModel):
    kind: Literal["judge", "change"]
    collection: str
    document_id: str
    file: str
    organization_id: str | None = None
    drawing: bool = False


def after_read(document: DocumentSearchable, before: Applied | None, organization_id: str | None) -> AfterRead | None:
    read_before = before.file if before is not None else None
    if read_before == document.file:
        return None
    learned = document.learned
    return AfterRead(
        kind="judge" if read_before is None else "change",
        collection=document.scope,
        document_id=document.id,
        file=document.file,
        organization_id=organization_id,
        drawing=bool(learned and learned.coverage.drawings > 0 and document.name.lower().endswith(".pdf")),
    )


def summary_llm() -> Any:
    from agent.knowledge.factory import get_active_ingestor

    return getattr(get_active_ingestor(), "summary_llm", None)


def run(step: AfterRead, llm: Any = None, thumbnails: Thumbnails | None = None) -> dict[str, Any]:
    llm = llm if llm is not None else summary_llm()
    if step.kind == "change":
        return record_change(step, llm)
    return suggest_revision(step, llm, thumbnails)


def missing(step: AfterRead, fact: str) -> dict[str, Any]:
    logger.info("The %s step after reading %s did not run: it needs %s", step.kind, step.document_id, fact)
    return {"missing": fact}


def _rows(collection: str) -> list[Any]:
    from agent.knowledge import get_available_documents

    return list(get_available_documents(collection))


def _own(rows: Sequence[Any], step: AfterRead) -> Any:
    return next((row for row in rows if getattr(row, "document_id", None) == step.document_id), None)


def record_change(step: AfterRead, llm: Any) -> dict[str, Any]:
    from agent.knowledge import learned_revisions
    from agent.knowledge import set_document_change_summary

    applied = learned_revisions.last_applied(step.document_id)
    if applied is None or applied.file != step.file:
        return missing(step, "this file as the last one read; a newer read has its own step")
    own = _own(_rows(step.collection), step)
    if own is None:
        return missing(step, "the document's row")
    if not (own.summary or "").strip():
        return missing(step, "a summary of the new file")
    if not applied.previous_summary:
        set_document_change_summary(step.collection, own.file_name, None, None, document_id=step.document_id)
        return missing(step, "a summary of the file before")
    change = summarize_change(
        RevisionDocument(file_name=own.file_name, summary=applied.previous_summary),
        RevisionDocument(file_name=own.file_name, summary=own.summary),
        llm,
    )
    basis = own.file_name if change else None
    set_document_change_summary(step.collection, own.file_name, change, basis, document_id=step.document_id)
    return {"change": change}


def revision_document(row: Any) -> RevisionDocument:
    revision = parse_revision_name(row.file_name)
    return RevisionDocument(
        file_name=row.file_name,
        summary=row.summary or "",
        doc_class=row.doc_class,
        tags=tuple(row.tags or ()),
        revision=revision_label(revision) if revision is not None else None,
        series_key=series_key_of(row.file_name),
        revision_facts=row.revision_facts,
    )


def candidate_rows(own: Any, rows: Sequence[Any], reading: set[str]) -> list[Any]:
    return [
        row
        for row in rows
        if row.file_name != own.file_name
        and getattr(row, "document_id", None) != own.document_id
        and not row.superseded_by
        and (row.summary or "").strip()
        and row.file_name not in reading
        and not _refused_by(own.revision_suggestion, row)
        and not dated_series(own, row)
    ]


def _reading(collection: str) -> set[str]:
    from agent.knowledge import learned_revisions

    return set(learned_revisions.in_flight_files([collection]).get(collection, []))


def suggest_revision(step: AfterRead, llm: Any, thumbnails: Thumbnails | None = None) -> dict[str, Any]:
    from agent.knowledge import set_document_revision_suggestion

    rows = _rows(step.collection)
    own = _own(rows, step)
    if own is None:
        return missing(step, "the document's row")
    if not (own.summary or "").strip():
        return missing(step, "a summary of the document")
    candidates = candidate_rows(own, rows, _reading(step.collection))
    if not candidates:
        return {"suggestion": None}
    verdict = looked(step, own, candidates, thumbnails) or judge_revision(
        revision_document(own), [revision_document(row) for row in candidates], llm
    )
    if verdict is None:
        return {"suggestion": None}
    suggestion = with_older_id(verdict.as_suggestion(), candidates)
    set_document_revision_suggestion(step.collection, own.file_name, suggestion, document_id=step.document_id)
    return {"suggestion": suggestion}


def with_older_id(suggestion: dict[str, Any], candidates: Sequence[Any]) -> dict[str, Any]:
    named = [row for row in candidates if row.file_name == suggestion.get("of")]
    older_id = getattr(named[0], "document_id", None) if len(named) == 1 else None
    return {**suggestion, "of_id": older_id} if older_id else suggestion


def looked(
    step: AfterRead, own: Any, candidates: Sequence[Any], thumbnails: Thumbnails | None = None
) -> RevisionVerdict | None:
    if not step.drawing or identifies_document(own.revision_facts):
        return None
    if step.organization_id is None:
        missing(step, "the organization of the push to fetch the sheets for the sheet match")
        return None
    try:
        return match_sheet(step, candidates, thumbnails or stored_thumbnails(step.organization_id))
    except Exception:  # noqa: BLE001 - the look is a suggestion; without it the judge reads as before
        logger.warning("The sheet match of %s failed", step.document_id, exc_info=True)
        return None


def sheet_candidates(rows: Sequence[Any]) -> list[Any]:
    pdfs = [row for row in rows if str(row.file_name).lower().endswith(".pdf") and getattr(row, "document_id", None)]
    return sorted(pdfs, key=lambda row: str(getattr(row, "added_at", "") or ""), reverse=True)[:MOST_SHEETS]


def as_png(picture: bytes | None) -> bytes | None:
    if not picture:
        return None
    from PIL import Image

    with Image.open(io.BytesIO(picture)) as image:
        out = io.BytesIO()
        image.convert("RGB").save(out, format="PNG")
        return out.getvalue()


def stored_thumbnails(organization_id: str) -> Thumbnails:
    from agent.common import file_service

    def one(file: str | None) -> bytes | None:
        if not file:
            return None
        try:
            picture = file_service.page_picture(
                organization_id, file, 1, long_side=THUMBNAIL_SIDE, timeout=PICTURE_TIMEOUT_S
            )
        except Exception:  # noqa: BLE001 - a sheet that cannot be fetched is not shown
            logger.info("Sheet match: the first page of file %s could not be fetched", file)
            return None
        return as_png(picture)

    def file_of(row: Any) -> str | None:
        declared = file_service.document(organization_id, row.document_id)
        return declared.file if declared is not None else None

    def load(rows: Sequence[Any]) -> list[bytes | None]:
        return [one(row if isinstance(row, str) else file_of(row)) for row in rows]

    return load


def sheet_question(count: int) -> dict[str, Any]:
    options = {f"s{index + 1}": f"Existing sheet {index + 1}" for index in range(count)}
    return decisions.choice(
        "The first image is a drawing sheet just uploaded to this project; the images after it are existing sheets "
        "of the project, each labelled with its number. Which existing sheet shows the same drawing at an earlier "
        "revision: the same building part, the same view and the same layout, changed only in details?",
        {**options, NONE: "None of them is the same drawing"},
    )


def match_sheet(step: AfterRead, rows: Sequence[Any], thumbnails: Thumbnails) -> RevisionVerdict | None:
    candidates = sheet_candidates(rows)
    if not candidates:
        return None
    new, *pictures = thumbnails([step.file, *candidates])
    shown = [(row, picture) for row, picture in zip(candidates, pictures, strict=True) if picture]
    if new is None or not shown:
        return None
    state: list[dict[str, Any]] = [decisions.text_part("The sheet just uploaded:"), decisions.image_part(new)]
    for index, (_, picture) in enumerate(shown):
        state += [decisions.text_part(f"Existing sheet {index + 1}:"), decisions.image_part(picture)]
    decision = decisions.decide_blocking(
        state,
        {"earlier": sheet_question(len(shown))},
        slot=SHEET_SLOT,
        timeout=SHEET_TIMEOUT_S,
        organization_id=step.organization_id,
    )
    return sheet_verdict(decision, [row for row, _ in shown])


def sheet_verdict(decision: decisions.Decision | None, shown: Sequence[Any]) -> RevisionVerdict | None:
    if decision is None:
        return None
    chosen, distribution = decision.choice("earlier")
    probability = distribution.get(chosen or "", 0.0)
    if not chosen or chosen == NONE or probability < SHEET_THRESHOLD or not chosen.startswith("s"):
        return None
    number = int(chosen[1:]) if chosen[1:].isdigit() else 0
    if not 1 <= number <= len(shown):
        return None
    row = shown[number - 1]
    reason = f"The same drawing by appearance (p {probability:.2f}); no drawing number was read."
    return RevisionVerdict(of=row.file_name, confidence=round(probability, 3), reason=reason, basis="sheet")


def workflows() -> list[Any]:
    from agent.common import orchestrator_client

    return [_declare(orchestrator_client.client())]


_declared: dict[int, Any] = {}


def _declare(client: Any) -> Any:
    if id(client) in _declared:
        return _declared[id(client)]
    workflow = client.workflow(name=WORKFLOW, input_validator=AfterRead)
    workflow.task(name=STEP, execution_timeout=TIMEOUT, schedule_timeout=SCHEDULE_TIMEOUT, retries=RETRIES)(
        after_read_step
    )
    _declared[id(client)] = workflow
    return workflow


def _booked(step: AfterRead) -> dict[str, Any]:
    from agent.common.cost_tracking import USAGE_ACTIVITY_INGEST
    from agent.common.cost_tracking import BudgetSnapshot
    from agent.common.cost_tracking import track_llm_costs

    identity = {"organization_id": step.organization_id}
    with track_llm_costs(identity=identity, budget=BudgetSnapshot(), activity=USAGE_ACTIVITY_INGEST):
        return run(step)


def after_read_step(step: AfterRead, ctx: Any = None) -> dict[str, Any]:
    from agent.common import orchestrator_client

    try:
        return {"document_id": step.document_id, "kind": step.kind, **_booked(step)}
    except Exception as error:
        raise orchestrator_client.sanitized(f"After reading {step.document_id}", error) from None


def start(step: AfterRead) -> bool:
    try:
        workflows()[0].run(step, wait_for_result=False, additional_metadata={"document_id": step.document_id})
    except Exception:  # noqa: BLE001 - the push is applied; a step that could not start is logged, not retried
        logger.warning("The %s step after reading %s did not start", step.kind, step.document_id, exc_info=True)
        return False
    return True

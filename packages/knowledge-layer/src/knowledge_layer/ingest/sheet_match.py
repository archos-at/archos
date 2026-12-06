from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common import decisions
from agent.knowledge.document_revisions import RevisionVerdict
from knowledge_layer.sheet.page_images import THUMBNAIL_SIDE_PX
from knowledge_layer.sheet.page_images import shown_jpeg

logger = logging.getLogger(__name__)

SLOT = "revision:sheet_match"
TIMEOUT_S = 10.0
LOAD_TIMEOUT_S = 15.0
MAX_CANDIDATES = 8
THRESHOLD = 0.8
BASIS = "sheet"
NONE = "none"

Loader = Callable[[Sequence[Any]], list[bytes | None]]


@dataclass(frozen=True)
class SheetLook:
    source: str
    page: int
    organization_id: str | None


def question(count: int) -> dict[str, Any]:
    options = {f"s{index + 1}": f"Existing sheet {index + 1}" for index in range(count)}
    return decisions.choice(
        "The first image is a drawing sheet just uploaded to this project; the images after it are existing sheets "
        "of the project, each labelled with its number. Which existing sheet shows the same drawing at an earlier "
        "revision: the same building part, the same view and the same layout, changed only in details?",
        {**options, NONE: "None of them is the same drawing"},
    )


def _thumbnail(pdf: str | bytes, page: int) -> bytes | None:
    from knowledge_layer.ingest.processing import render_pdf_pages

    if isinstance(pdf, bytes):
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".pdf") as handle:
            handle.write(pdf)
            handle.flush()
            return _thumbnail(handle.name, page)
    rendered = render_pdf_pages(pdf, [page], max_dim=THUMBNAIL_SIDE_PX).get(page)
    return shown_jpeg(rendered, THUMBNAIL_SIDE_PX).png if rendered else None


def _stored(collection: str, organization_id: str | None) -> Loader:
    from knowledge_layer.page_image import load_stored_bytes

    async def one(row: Any) -> bytes | None:
        try:
            return await load_stored_bytes(
                collection,
                row.file_name,
                organization_id=organization_id,
                document_id=getattr(row, "document_id", None),
                timeout=LOAD_TIMEOUT_S,
            )
        except Exception:  # noqa: BLE001 - a candidate that cannot be fetched is not shown
            logger.info("Sheet match: %s could not be fetched", row.file_name)
            return None

    def load(rows: Sequence[Any]) -> list[bytes | None]:
        async def every() -> list[bytes | None]:
            return list(await asyncio.gather(*(one(row) for row in rows)))

        return asyncio.run(every())

    return load


def pdf_candidates(rows: Sequence[Any]) -> list[Any]:
    pdfs = [row for row in rows if str(row.file_name).lower().endswith(".pdf")]
    return sorted(pdfs, key=lambda row: str(getattr(row, "added_at", "") or ""), reverse=True)[:MAX_CANDIDATES]


def match_sheet(
    look: SheetLook, rows: Sequence[Any], collection: str, *, load: Loader | None = None
) -> RevisionVerdict | None:
    candidates = pdf_candidates(rows)
    new = _thumbnail(look.source, look.page) if candidates else None
    if new is None:
        return None
    fetched = (load or _stored(collection, look.organization_id))(candidates)
    shown = [
        (row, thumb) for row, pdf in zip(candidates, fetched, strict=True) if pdf and (thumb := _thumbnail(pdf, 1))
    ]
    if not shown:
        return None
    state: list[dict[str, Any]] = [decisions.text_part("The sheet just uploaded:"), decisions.image_part(new)]
    for index, (_, thumb) in enumerate(shown):
        state += [decisions.text_part(f"Existing sheet {index + 1}:"), decisions.image_part(thumb)]
    decision = decisions.decide_blocking(
        state, {"earlier": question(len(shown))}, slot=SLOT, timeout=TIMEOUT_S, organization_id=look.organization_id
    )
    return verdict(decision, [row for row, _ in shown])


def verdict(decision: decisions.Decision | None, shown: Sequence[Any]) -> RevisionVerdict | None:
    if decision is None:
        return None
    chosen, distribution = decision.choice("earlier")
    probability = distribution.get(chosen or "", 0.0)
    if not chosen or chosen == NONE or probability < THRESHOLD or not chosen.startswith("s"):
        return None
    number = int(chosen[1:]) if chosen[1:].isdigit() else 0
    if not 1 <= number <= len(shown):
        return None
    row = shown[number - 1]
    reason = f"The same drawing by appearance (p {probability:.2f}); no drawing number was read."
    return RevisionVerdict(of=row.file_name, confidence=round(probability, 3), reason=reason, basis=BASIS)

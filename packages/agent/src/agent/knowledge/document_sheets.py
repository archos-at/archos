from __future__ import annotations

import logging
from collections.abc import Iterable
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from agent.common import bff_http

logger = logging.getLogger(__name__)

SHEETS_PATH = "/api/internal/document-pages"
SHEETS_TIMEOUT_S = 5.0


@dataclass(frozen=True)
class SheetFacts:
    page: int
    drawing_number: str | None = None
    revision_index: str | None = None
    scale: str | None = None

    def as_prompt_facts(self) -> dict[str, Any]:
        facts = {
            "page": self.page,
            "drawing_number": self.drawing_number,
            "index": self.revision_index,
            "scale": self.scale,
        }
        return {key: value for key, value in facts.items() if value is not None}


def _printed(value: Any) -> str | None:
    text = value.strip() if isinstance(value, str) else ""
    return text or None


def _value(raw: Any, wire_key: str, attribute: str) -> Any:
    if isinstance(raw, Mapping):
        return raw.get(wire_key)
    return getattr(raw, attribute, None)


def sheet_facts(pages: Iterable[Any]) -> tuple[SheetFacts, ...]:
    found: list[SheetFacts] = []
    for raw in pages:
        page = _value(raw, "page", "page")
        sheet = SheetFacts(
            page=page if isinstance(page, int) and not isinstance(page, bool) else 0,
            drawing_number=_printed(_value(raw, "drawingNumber", "drawing_number")),
            revision_index=_printed(_value(raw, "revisionIndex", "revision_index")),
            scale=_printed(_value(raw, "scale", "scale")),
        )
        if sheet.page >= 1 and (sheet.drawing_number or sheet.revision_index or sheet.scale):
            found.append(sheet)
    return tuple(sorted(found, key=lambda sheet: sheet.page))


def read_document_sheets(organization_id: str | None, document_id: str | None) -> tuple[SheetFacts, ...]:
    if not organization_id or not document_id:
        return ()
    try:
        body = bff_http.get_json(
            SHEETS_PATH,
            timeout=SHEETS_TIMEOUT_S,
            query={"organizationId": organization_id, "documentId": document_id},
        )
    except bff_http.BffError as error:
        logger.warning("Sheets of document %s not read: %s", document_id, error)
        return ()
    pages = body.get("sheets") if isinstance(body, Mapping) else None
    return sheet_facts(pages if isinstance(pages, list) else ())

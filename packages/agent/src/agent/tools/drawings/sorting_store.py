from __future__ import annotations

import logging

from agent import project_context
from agent.common import bff_http
from agent.common.backend_tools import writes_refused
from agent.drawings import kept_sorting

from .sheet_source import LoadedSheet

logger = logging.getLogger(__name__)

SORTING_PATH = "/api/internal/drawing-symbol-sorting"
TIMEOUT_S = 10.0


def keep(loaded: LoadedSheet) -> None:
    plain = kept_sorting.unsaved(loaded.sheet)
    if plain is None or writes_refused() or not loaded.document_id or not loaded.version_id:
        return
    header, signature = project_context.get_request_envelope_from_context()
    if not (header and signature):
        return
    body = {"documentId": loaded.document_id, "versionId": loaded.version_id, "page": loaded.page, **plain}
    try:
        bff_http.post_json(
            SORTING_PATH,
            body,
            timeout=TIMEOUT_S,
            headers=bff_http.SignedEnvelope(header=header, signature=signature).headers(),
        )
    except Exception:  # noqa: BLE001 - a sorting not kept is sorted again at the next count
        logger.warning("drawing: the page's symbol sorting could not be kept", exc_info=True)
        return
    kept_sorting.saved(loaded.sheet)

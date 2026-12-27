from __future__ import annotations

from agent.lazy_exports import lazy_exports

_LAZY: dict[str, str] = {
    "LABEL_FILTERS": ".ranges",
    "ORDER_FILTERS": ".ranges",
    "PassageTarget": ".models",
    "RangeRefused": ".cursor",
    "ReadCursor": ".cursor",
    "ReadPassageConfig": ".tool",
    "_MAX_PASSAGE_CHUNKS": ".ranges",
    "_READ_PASSAGE_DESCRIPTION": ".tool",
    "_chunk_position": ".ranges",
    "_clause_sort_key": ".outline",
    "_current_revision": ".revisions",
    "_document_names": ".targets",
    "_fetch_all": ".fetch",
    "_outline_block": ".outline",
    "_page_clauses": ".ranges",
    "_parse_pages": ".cursor",
    "_passage_filters": ".ranges",
    "_passage_result": ".tool",
    "_range_order": ".ranges",
    "_resolve_targets": ".targets",
    "_store_silent_message": ".suggestions",
    "_whole_document_filters": ".outline",
    "_without_overlap": ".ranges",
    "decode_cursor": ".cursor",
    "encode_cursor": ".cursor",
    "joined_tables": ".tables",
    "older_revision_line": ".revisions",
    "outline_for": ".outline",
    "read_passage": ".tool",
    "read_place": ".labels",
    "table_part": ".tables",
    "unconfirmed_revision_line": ".revisions",
    "with_subclauses": ".subclauses",
}

__getattr__ = lazy_exports(__name__, _LAZY, cache=False)

__all__ = list(sorted(_LAZY))

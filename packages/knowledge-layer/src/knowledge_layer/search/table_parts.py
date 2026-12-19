import asyncio
import logging
from typing import Any

from .table_rows import fitted_table

logger = logging.getLogger(__name__)

PARTS_REACH = 12
JOINED_PARTS = "joined_parts"


def _split_table(chunk: Any) -> tuple[str, str, str] | None:
    from knowledge_layer.read_passage import table_part

    part = table_part(chunk)
    metadata = getattr(chunk, "metadata", None) or {}
    collection, clause = str(metadata.get("collection") or ""), str(metadata.get("clause_id") or "")
    if part is None or part[1] < 2 or not (collection and clause):
        return None
    return collection, str(chunk.file_name or ""), clause


async def whole_tables(retriever: Any, chunks: list, query: str | None = None) -> list:
    best = {key: chunk for chunk in reversed(chunks) if (key := _split_table(chunk))}
    if not best or getattr(retriever, "fetch", None) is None:
        return chunks
    joined = await asyncio.gather(*(_joined(retriever, chunk) for chunk in best.values()))
    fitted = [fitted_table(table, query) if table is not None else None for table in joined]
    whole = {key: table for key, table in zip(best, fitted, strict=True) if table is not None}
    shown, placed = [], set()
    for chunk in chunks:
        key = _split_table(chunk)
        if key not in whole:
            shown.append(chunk)
        elif key not in placed:
            placed.add(key)
            shown.append(whole[key])
    return shown


async def _joined(retriever: Any, best: Any) -> Any | None:
    from agent.knowledge.base import READING_ORDER
    from knowledge_layer.read_passage import PassageTarget
    from knowledge_layer.read_passage import _passage_filters
    from knowledge_layer.read_passage import joined_tables
    from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

    metadata = best.metadata or {}
    document = str(metadata.get(DOCUMENT_ID_FIELD) or "") or None
    target = PassageTarget(metadata["collection"], best.file_name, None, document_id=document)
    try:
        parts = await retriever.fetch(
            collection_name=target.collection,
            filters=_passage_filters(target, metadata["clause_id"], None),
            limit=PARTS_REACH,
            order_by=READING_ORDER,
        )
    except Exception:  # noqa: BLE001 - the ranked part is still a hit
        logger.warning("The parts of %s in %s were not fetched", metadata["clause_id"], best.file_name, exc_info=True)
        return None
    shown = joined_tables(list(parts or ()))
    if len(shown) != 1:
        return None
    tags = {key: metadata[key] for key in ("collection", "shelf") if key in metadata}
    tags[JOINED_PARTS] = len(parts)
    return shown[0].model_copy(update={"score": best.score, "metadata": {**shown[0].metadata, **tags}})

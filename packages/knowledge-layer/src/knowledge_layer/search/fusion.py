import logging
from contextlib import suppress

from .chunk_noise import without_noise
from .document_groups import document_key
from .focus import turn_focus

logger = logging.getLogger(__name__)


_MAX_CHUNKS_PER_DOC = 2


_EMBEDDING_MISMATCH_MARKER = "embedding mismatch"


def _is_embedding_mismatch(value: object) -> bool:
    if isinstance(value, BaseException):
        value = str(value)
    return isinstance(value, str) and _EMBEDDING_MISMATCH_MARKER in value.lower()


def _absent_collection(message: str) -> bool:
    return "collection" in message.lower() and "not found" in message.lower()


def failure_of(result: object) -> str:
    if isinstance(result, BaseException):
        message = f"{type(result).__name__}: {result}"
    elif getattr(result, "success", False):
        return ""
    else:
        message = str(getattr(result, "error_message", None) or "the search gave no reason")
    return "" if _absent_collection(message) or _is_embedding_mismatch(message) else message[:500]


def _rank_channel(chunks) -> list:
    by_rank: dict[int, object] = {}
    for position, chunk in enumerate(chunks):
        rank = getattr(chunk, "retrieval_rank", None)
        if not isinstance(rank, int) or isinstance(rank, bool) or rank < 0:
            rank = position
        while rank in by_rank:
            rank += 1
        by_rank[rank] = chunk
    if not by_rank:
        return []
    return [by_rank.get(rank) for rank in range(max(by_rank) + 1)]


def apply_diversity_cap(ordered, top_k: int, max_per_document: int) -> list:
    if max_per_document <= 0 or top_k <= 0:
        return list(ordered[:top_k])

    selected: list[int] = []
    deferred: list[int] = []
    per_doc: dict[tuple, int] = {}
    for index, chunk in enumerate(ordered):
        if len(selected) >= top_k:
            deferred.append(index)
            continue
        doc_key = document_key(chunk)
        if per_doc.get(doc_key, 0) < max_per_document:
            per_doc[doc_key] = per_doc.get(doc_key, 0) + 1
            selected.append(index)
        else:
            deferred.append(index)

    for index in deferred:
        if len(selected) >= top_k:
            break
        selected.append(index)

    return [ordered[index] for index in sorted(selected)]


def open_file_first(ordered, max_per_document: int, reserve=()) -> list:
    focus = turn_focus()
    if focus is None:
        return list(ordered)
    lead = max_per_document if max_per_document > 0 else _MAX_CHUNKS_PER_DOC
    leading = [chunk for chunk in ordered if focus.holds(chunk)][:lead]
    leading = leading or [chunk for chunk in reserve if focus.holds(chunk)][:lead]
    if not leading:
        return list(ordered)
    led = {id(chunk) for chunk in leading}
    return leading + [chunk for chunk in ordered if id(chunk) not in led]


def _noise_key(chunk) -> str:
    return getattr(chunk, "chunk_id", None) or str(getattr(chunk, "content", ""))


def pool_without_noise(pool, *, enabled: bool) -> tuple[object, frozenset[str]]:
    if not enabled:
        return pool, frozenset()
    kept, dropped = without_noise(pool.chunks)
    if not dropped:
        return pool, frozenset()
    kept_ids = {id(chunk) for chunk in kept}
    gone = frozenset(_noise_key(chunk) for chunk in pool.chunks if id(chunk) not in kept_ids)
    logger.info("OCR noise filter left out %d of %d ranked candidate(s)", dropped, len(pool.chunks))
    return pool.model_copy(update={"chunks": kept}), gone


def _mismatch_of(result: object) -> str:
    message = str(result) if isinstance(result, BaseException) else getattr(result, "error_message", None) or ""
    return message[:500] if _is_embedding_mismatch(message) else ""


def _sorted_results(results) -> tuple[list, list[str], list[str]]:
    answered: list = []
    mismatches: dict[str, None] = {}
    failures: dict[str, None] = {}
    for result in results:
        if not isinstance(result, BaseException) and getattr(result, "success", False):
            answered.append(result)
        elif mismatch := _mismatch_of(result):
            logger.error("Knowledge layer embedding mismatch, skipping: %s", mismatch)
            mismatches[mismatch] = None
        elif failure := failure_of(result):
            logger.warning("Knowledge layer failed, skipping: %s", failure)
            failures[failure] = None
        else:
            logger.debug("Knowledge layer absent, skipping: %s", result)
    return answered, list(mismatches), list(failures)


def merge_results(results, query: str, top_k: int, backend_name: str, max_per_document: int = _MAX_CHUNKS_PER_DOC):
    from agent.knowledge.schema import RetrievalResult

    answered, mismatches, failures = _sorted_results(results)
    backend = next((result.backend for result in reversed(answered) if result.backend), backend_name)
    if not answered and (mismatches or failures):
        detail = "; ".join([*mismatches, *failures])
        return RetrievalResult(success=False, chunks=[], query=query, backend=backend, error_message=detail)

    merged_chunks = []
    for chunk, _fused_rank, fused_score in _fuse_channels([_rank_channel(result.chunks) for result in answered]):
        with suppress(Exception):
            chunk.fusion_score = fused_score
        merged_chunks.append(chunk)

    merged_chunks = open_file_first(merged_chunks, max_per_document)
    merged_top_k = apply_diversity_cap(merged_chunks, top_k, max_per_document)

    degraded = None
    if mismatches:
        degraded = (
            f"Degraded retrieval: {len(mismatches)} collection(s) skipped "
            f"due to embedding mismatch ({'; '.join(mismatches)}). Results cover only the "
            "remaining collections and are incomplete."
        )
    return RetrievalResult(success=True, chunks=merged_top_k, query=query, backend=backend, error_message=degraded)


def _fuse_channels(channels: list[list]) -> list[tuple]:
    try:
        from knowledge_layer.search.hybrid import fuse_with_ranks

        return fuse_with_ranks(channels)
    except Exception as exc:  # pragma: no cover - import/fusion failure is fail-open
        logger.warning("Cross-collection rank fusion unavailable, using collection order: %s", exc)
        flat = [chunk for channel in channels for chunk in channel if chunk is not None]
        return [(chunk, rank, 0.0) for rank, chunk in enumerate(flat)]

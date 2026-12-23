from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from agent.knowledge.law_lookup.as_of import today
from agent.knowledge.law_lookup.cache import fetch_document_cached
from agent.knowledge.law_lookup.candidates import Candidate
from agent.knowledge.law_lookup.client import Document
from agent.knowledge.law_lookup.trace import LookupTrace

logger = logging.getLogger(__name__)

MAX_FETCHES = 2
MAX_REASON_CHARS = 200


@dataclass(frozen=True)
class FetchedDocument:
    candidate: Candidate
    document: Document


async def fetch_documents(
    client, candidates: list[Candidate], trace: LookupTrace, ttl: int, limit: int = MAX_FETCHES
) -> list[FetchedDocument]:
    distinct: dict[str, Candidate] = {}
    for candidate in candidates:
        if candidate.fetchable:
            distinct.setdefault(candidate.url, candidate)
    targets = list(enumerate(distinct.values()))[:limit]
    read: list[tuple[int, FetchedDocument]] = []
    while targets:
        targets = await _read_round(client, targets, trace, ttl, read)
    return [document for _rank, document in sorted(read, key=lambda pair: pair[0])]


async def _read_round(client, targets, trace: LookupTrace, ttl: int, read: list) -> list[tuple[int, Candidate]]:
    results = await asyncio.gather(
        *(fetch_document_cached(client, candidate.url, ttl, _read_on(candidate)) for _rank, candidate in targets),
        return_exceptions=True,
    )
    fallbacks = []
    for (rank, candidate), result in zip(targets, results, strict=True):
        if not isinstance(result, BaseException):
            _keep(rank, candidate, result, trace, read)
            continue
        _note_failure(candidate, result, trace)
        if candidate.fallback is not None and candidate.fallback.url not in trace.fetched:
            fallbacks.append((rank, candidate.fallback))
    return fallbacks


def _read_on(candidate: Candidate) -> str:
    return "" if candidate.version_date else today().isoformat()


def _keep(rank: int, candidate: Candidate, document: Document, trace: LookupTrace, read: list) -> None:
    if candidate.url in trace.fetched:
        return
    trace.fetched.append(candidate.url)
    read.append((rank, FetchedDocument(candidate=candidate, document=document)))


def _note_failure(candidate: Candidate, error: BaseException, trace: LookupTrace) -> None:
    logger.info("law_lookup: fetch failed for %s (%s)", candidate.url, error)
    trace.failed[candidate.url] = str(error)[:MAX_REASON_CHARS]

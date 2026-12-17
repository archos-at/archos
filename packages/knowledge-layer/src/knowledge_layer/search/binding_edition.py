from __future__ import annotations

import re
from collections.abc import Callable

YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
SITE_ROLES = frozenset({"binding", "interpretation"})


def _context_uses() -> tuple:
    from agent.common.knowledge_context import gate_policy
    from agent.common.knowledge_context import get_turn_knowledge_context

    context = get_turn_knowledge_context()
    if context is None or not gate_policy(context.gate).may_bind:
        return ()
    return context.uses


def _binding_uses() -> tuple:
    return tuple(use for use in _context_uses() if use.role == "binding")


def site_editions() -> list[str]:
    uses = _context_uses()
    if not any(use.role == "binding" for use in uses):
        return []
    return sorted({use.edition_id for use in uses if use.role in SITE_ROLES and use.edition_id})


def binds_here(edition_id: str | None, file_name: str | None) -> bool:
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    return any(
        (edition_id and use.edition_id == edition_id) or (name and name in (f.lower() for f in use.corpus_files))
        for use in _binding_uses()
    )


def _named(edition_id: str, use, years: set[str]) -> bool:
    names = f"{edition_id} {use.edition_label or ''}" if use else edition_id
    return any(year in names for year in years)


def _out_of_place(query: str) -> Callable[[str | None], bool]:
    uses = _context_uses()
    bound_works = {use.work_id for use in uses if use.role == "binding"}
    if not bound_works:
        return lambda edition_id: False
    by_edition = {use.edition_id: use for use in uses if use.edition_id}
    years = set(YEAR.findall(query))

    def out_of_place(edition_id: str | None) -> bool:
        if not edition_id or edition_id in by_edition and by_edition[edition_id].role == "binding":
            return False
        use = by_edition.get(edition_id)
        beside = use is None or use.work_id in bound_works
        return beside and not _named(edition_id, use, years)

    return out_of_place


def binding_editions_first(chunks, query: str) -> list:
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    out_of_place = _out_of_place(query)
    behind = [out_of_place((chunk.metadata or {}).get(KNOWLEDGE_EDITION_FIELD)) for chunk in chunks]
    return [chunk for chunk, last in zip(chunks, behind, strict=True) if not last] + [
        chunk for chunk, last in zip(chunks, behind, strict=True) if last
    ]

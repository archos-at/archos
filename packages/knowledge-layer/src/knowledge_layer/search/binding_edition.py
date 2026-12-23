from __future__ import annotations

SITE_ROLES = frozenset({"binding", "interpretation"})
CLAUSE_FIELD = "clause_id"


def _context_uses() -> tuple:
    from agent.common.knowledge_context import gate_policy
    from agent.common.knowledge_context import get_turn_knowledge_context

    context = get_turn_knowledge_context()
    if context is None or not gate_policy(context.gate).may_bind:
        return ()
    return context.uses


def _binding_uses() -> tuple:
    return tuple(use for use in _context_uses() if use.role == "binding")


def _site_uses() -> list:
    uses = _context_uses()
    unsettled = {use.edition_id for use in uses if use.scope_unsettled}
    return [
        use
        for use in uses
        if use.role in SITE_ROLES
        and use.edition_id
        and use.edition_id not in unsettled
        and (use.related_edition_id is None or use.related_edition_id not in unsettled)
    ]


def site_editions() -> list[str]:
    return sorted({use.edition_id for use in _site_uses()})


def explained_editions() -> dict[str, str]:
    settled = frozenset(site_editions())
    return {
        use.edition_id: use.related_edition_id
        for use in _site_uses()
        if use.role == "interpretation" and use.related_edition_id in settled
    }


def binds_here(edition_id: str | None, file_name: str | None) -> bool:
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    return any(
        (edition_id and use.edition_id == edition_id) or (name and name in (f.lower() for f in use.corpus_files))
        for use in _binding_uses()
    )


def edition_of(chunk) -> str | None:
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    return (getattr(chunk, "metadata", None) or {}).get(KNOWLEDGE_EDITION_FIELD)


def binding_editions_first(chunks: list) -> list:
    editions = frozenset(site_editions())
    if not editions:
        return list(chunks)
    first = [chunk for chunk in chunks if edition_of(chunk) in editions]
    return _rule_before_commentary(first) + [chunk for chunk in chunks if edition_of(chunk) not in editions]


def clause_of(chunk) -> str | None:
    return (getattr(chunk, "metadata", None) or {}).get(CLAUSE_FIELD)


def _rule_before_commentary(chunks: list) -> list:
    explained = explained_editions()
    rules: dict[tuple[str, str], object] = {}
    for chunk in chunks:
        if edition_of(chunk) not in explained and clause_of(chunk):
            rules.setdefault((edition_of(chunk), clause_of(chunk)), chunk)
    ordered: dict[int, object] = {}
    for chunk in chunks:
        rule = rules.get((explained.get(edition_of(chunk)), clause_of(chunk)), chunk)
        ordered.setdefault(id(rule), rule)
        ordered.setdefault(id(chunk), chunk)
    return list(ordered.values())

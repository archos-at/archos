from __future__ import annotations

import re

from .chunk_noise import is_drawing

SITE_ROLES = frozenset({"binding", "interpretation"})
CLAUSE_FIELD = "clause_id"
RELEVANCE_FIELD = "relevance"
OPEN_SCOPE_LEAD = 0.03
CITED_RULE_REACH = 0.05


def _context_uses() -> tuple:
    from agent.common.knowledge_context import gate_policy
    from agent.common.knowledge_context import get_turn_knowledge_context

    context = get_turn_knowledge_context()
    if context is None or not gate_policy(context.gate).may_bind:
        return ()
    return context.uses


def _binding_uses() -> tuple:
    return tuple(use for use in _context_uses() if use.role == "binding")


def _uses_with_a_site_role() -> list:
    return [use for use in _context_uses() if use.role in SITE_ROLES and use.edition_id]


def editions_of_open_scope() -> frozenset[str]:
    uses = _uses_with_a_site_role()
    unsettled = {use.edition_id for use in _context_uses() if use.scope_unsettled}
    return frozenset(use.edition_id for use in uses if {use.edition_id, use.related_edition_id} & unsettled)


def searched_editions() -> list[str]:
    return sorted({use.edition_id for use in _uses_with_a_site_role()})


def _commentary_uses() -> list:
    return [use for use in _uses_with_a_site_role() if use.role == "interpretation"]


def explained_editions() -> dict[str, str]:
    searched = frozenset(searched_editions())
    return {use.edition_id: use.related_edition_id for use in _commentary_uses() if use.related_edition_id in searched}


def binds_here(edition_id: str | None, file_name: str | None) -> bool:
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    return any(
        (edition_id and use.edition_id == edition_id) or (name and name in (f.lower() for f in use.corpus_files))
        for use in _binding_uses()
    )


def edition_of(chunk) -> str | None:
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    return (getattr(chunk, "metadata", None) or {}).get(KNOWLEDGE_EDITION_FIELD)


def with_relevance(chunk, score: float):
    chunk.metadata = {**(getattr(chunk, "metadata", None) or {}), RELEVANCE_FIELD: score}
    return chunk


def _relevance(chunk) -> float | None:
    return (getattr(chunk, "metadata", None) or {}).get(RELEVANCE_FIELD)


def _within(reach: float, chunk, leader) -> bool:
    score, best = _relevance(chunk), _relevance(leader)
    return score is None or best is None or score >= best - reach


def binding_editions_first(chunks: list) -> list:
    editions = frozenset(searched_editions())
    if not editions:
        return list(chunks)
    first = [chunk for chunk in chunks if edition_of(chunk) in editions]
    return _passages_ordered(first) + [chunk for chunk in chunks if edition_of(chunk) not in editions]


def _passages_ordered(chunks: list) -> list:
    passages = [chunk for chunk in chunks if not is_drawing(chunk)]
    ordered = iter(_cited_rule_before_the_leader(_rule_before_commentary(_general_rule_leads(passages))))
    return [chunk if is_drawing(chunk) else next(ordered) for chunk in chunks]


def _general_rule_leads(chunks: list) -> list:
    of_open_scope = editions_of_open_scope()
    general = next((chunk for chunk in chunks if edition_of(chunk) not in of_open_scope), None)
    if general is None or not _within(OPEN_SCOPE_LEAD, general, chunks[0]):
        return chunks
    return [general, *(chunk for chunk in chunks if chunk is not general)]


def clause_of(chunk) -> str | None:
    return (getattr(chunk, "metadata", None) or {}).get(CLAUSE_FIELD)


def _cites(chunk, other) -> bool:
    clause = clause_of(other) or ""
    if "." not in clause or clause == clause_of(chunk) or edition_of(chunk) != edition_of(other):
        return False
    text = str(getattr(chunk, "content", ""))
    return re.search(rf"(?<![\w.]){re.escape(clause)}(?!\w|\.\d)", text) is not None


def _cited_rule_before_the_leader(chunks: list) -> list:
    if not chunks:
        return chunks
    leader, commentary = chunks[0], {use.edition_id for use in _commentary_uses()}
    cited = [
        chunk
        for chunk in chunks[1:]
        if edition_of(chunk) not in commentary
        and _within(CITED_RULE_REACH, chunk, leader)
        and _cites(leader, chunk)
        and not _cites(chunk, leader)
    ]
    return cited + [chunk for chunk in chunks if not any(chunk is rule for rule in cited)]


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

from __future__ import annotations


def _binding_uses() -> tuple:
    from agent.common.knowledge_context import gate_policy
    from agent.common.knowledge_context import get_turn_knowledge_context

    context = get_turn_knowledge_context()
    if context is None or not gate_policy(context.gate).may_bind:
        return ()
    return tuple(use for use in context.uses if use.role == "binding")


def binds_here(edition_id: str | None, file_name: str | None) -> bool:
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    return any(
        (edition_id and use.edition_id == edition_id) or (name and name in (f.lower() for f in use.corpus_files))
        for use in _binding_uses()
    )

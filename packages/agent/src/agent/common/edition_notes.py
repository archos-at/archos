from __future__ import annotations

from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import editions_in_reach
from agent.common.knowledge_context import gate_policy
from agent.common.knowledge_context import get_turn_knowledge_context

_BASES = {
    "project": "this project's site",
    "office": "the office's default place, no project site is stated",
}


def site_phrase(context: KnowledgeContext) -> str:
    place = context.site_places[0] if context.site_places else ""
    basis = _BASES.get(context.site_basis or "", "")
    if not place:
        return f"at {basis or 'the stated site'}"
    return f"in {place} ({basis})" if basis else f"in {place}"


def edition_note(edition_id: str | None, file_name: str | None, *, base: bool) -> str | None:
    corpus_name = (file_name or "").rsplit("/", 1)[-1].lower() if base else ""
    edition = next((item for item in editions_in_reach() if _is_hit(item, edition_id, corpus_name)), None)
    context = get_turn_knowledge_context()
    if context is None or no_edition_marked():
        return _bindings_note(edition)
    use = next((item for item in context.uses if _is_hit(item, edition_id, corpus_name)), None)
    if use is not None:
        return _site_note(use, edition, context)
    if edition is None or not gate_policy(context.gate).settled:
        return _bindings_note(edition)
    return f"{_bindings_note(edition)}; not the edition that binds {site_phrase(context)}"


def _is_hit(item: EditionUse | EditionBindings, edition_id: str | None, corpus_name: str) -> bool:
    if edition_id:
        return item.edition_id == edition_id
    return bool(corpus_name) and corpus_name in (name.lower() for name in item.corpus_files)


def _bindings_note(edition: EditionBindings | None) -> str | None:
    if edition is None:
        return None
    return f"{edition.label}: binding in {', '.join(edition.binding_in) or 'no Land'}"


def _site_note(use: EditionUse, edition: EditionBindings | None, context: KnowledgeContext) -> str:
    label = use.edition_label or use.designation or "this edition"
    role = use.role.replace("_", " ")
    through = f" through {use.route.designation}" if use.route is not None and use.route.designation else ""
    since = f" since {use.role_since}" if use.role_since else ""
    uncurated = ", from a source not yet reviewed" if use.qualifier == "uncurated" else ""
    elsewhere = [name for name in (edition.binding_in if edition else ()) if name not in context.site_places]
    others = f"; {'also ' if use.role == 'binding' else ''}binding in {', '.join(elsewhere)}" if elsewhere else ""
    return f"{label}: {role} {site_phrase(context)}{through}{since}{uncurated}{others}"


def no_edition_marked() -> bool:
    context = get_turn_knowledge_context()
    return context is None or not context.uses or not gate_policy(context.gate).may_bind


def without_site(note: str) -> tuple[str, str | None]:
    for basis in _BASES.values():
        marked, found, rest = note.partition(f" ({basis})")
        if found:
            return marked + rest, f"{marked.rpartition(' in ')[2]}, {basis}"
    return note, None

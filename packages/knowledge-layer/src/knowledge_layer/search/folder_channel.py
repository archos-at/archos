from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from typing import Any

logger = logging.getLogger(__name__)


def _enabled() -> bool:
    from agent.knowledge.folder_cards import gate
    from agent.project_context import get_organization_id_from_context

    return gate.enabled_for(get_organization_id_from_context())


def _office_scopes(collections: Sequence[str]) -> list[str]:
    from knowledge_layer.vector_store import Physical
    from knowledge_layer.vector_store import physical_for_scope

    return [name for name in dict.fromkeys(collections) if physical_for_scope(name) is Physical.OFFICE]


def _matches(retriever: Any, scopes: list[str], query_text: str, folder: str | None) -> list:
    from knowledge_layer.vector_store import get_store
    from knowledge_layer.vector_store import search_folders

    vector = retriever.embed_query(query_text)
    store = get_store(retriever.embedding_identity())
    store.check_identity(scopes[0])
    return search_folders(store, scopes, vector, query=query_text, folder=folder)


def folder_lines(hits: Sequence[Any], hint: str, answer: Sequence[Any] = ()) -> str:
    from knowledge_layer.vector_store import render_folder_hits

    from .guideline_scope import guideline_families

    asked = guideline_families(hint) or (_lead_guidelines(answer) if hits else frozenset())
    return render_folder_hits([hit for hit in hits if not asked or guideline_families(_card(hit)) & asked], hint)


def _lead_guidelines(answer: Sequence[Any]) -> frozenset[str]:
    from agent.common.source_kinds import Shelf

    from .guideline_scope import guideline_families
    from .hit_metadata import hit_display_title
    from .hit_metadata import resolve_display_titles

    lead = answer[0] if answer else None
    if lead is None or str((lead.metadata or {}).get("shelf") or "") != Shelf.BASE:
        return frozenset()
    return guideline_families(hit_display_title(lead, resolve_display_titles([lead])))


def _card(hit: Any) -> str:
    return f"{hit.folder_path} {hit.abstract}"


async def folder_matches(retriever: Any, collections: Sequence[str], query_text: str, *, folder: str | None) -> list:
    scopes = _office_scopes(collections)
    if not scopes or not await asyncio.to_thread(_enabled):
        return []
    try:
        return await asyncio.to_thread(_matches, retriever, scopes, query_text, folder)
    except Exception:  # noqa: BLE001 - the passages are the answer; a folder is a hint
        logger.debug("Folder channel skipped", exc_info=True)
        return []

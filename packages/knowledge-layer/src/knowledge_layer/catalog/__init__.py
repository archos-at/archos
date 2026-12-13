from __future__ import annotations

from agent.lazy_exports import lazy_exports

_LAZY: dict[str, str] = {
    "KnowledgeCatalog": ".knowledge_catalog",
    "files_from_payloads": ".listing",
}

__getattr__ = lazy_exports(__name__, _LAZY, cache=False)

__all__ = [
    "KnowledgeCatalog",
    "files_from_payloads",
]

from __future__ import annotations

from typing import Any

from agent.common.licensed_text import LicenceTerms
from agent.common.licensed_text import current_capture
from agent.common.licensed_text import licence_from_metadata


def terms_of(chunk: Any) -> LicenceTerms | None:
    return licence_from_metadata(getattr(chunk, "metadata", None))


def withheld(terms: LicenceTerms | None) -> bool:
    if terms is None or not terms.licensed:
        return False
    capture = current_capture()
    return not (terms.ai_processing and capture is not None and capture.text_allowed)


def rerank_documents(chunks: list[Any], max_chars: int) -> tuple[list[str], bool]:
    documents: list[str] = []
    licensed = False
    for chunk in chunks:
        terms = terms_of(chunk)
        readable = not withheld(terms)
        licensed = licensed or (terms is not None and terms.licensed and readable)
        documents.append(str(getattr(chunk, "content", ""))[:max_chars] if readable else "")
    return documents, licensed

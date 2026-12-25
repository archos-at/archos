from __future__ import annotations

from typing import Any

from agent.common.grounding_block import GroundingHit


def grounding_hit(**changes: Any) -> GroundingHit:
    fields = {
        "file_name": "source.pdf",
        "page": 12,
        "shelf": "base",
        "collection": "base_corpus",
        "doc_class": None,
        "folder_path": None,
        "clause": None,
        "score": 0.9,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": None,
        "body": "",
        **changes,
    }
    named = {"citation_key": f"{fields['file_name']}, p.{fields['page']}", "display_title": fields["file_name"]}
    return GroundingHit(**{**named, **fields})

from __future__ import annotations


def search_row_fields(
    query: str, match: str | None, folder: str | None, file_name: str | None, shelf: str | None
) -> dict[str, str | None]:
    mode = (match or "meaning").strip().lower()
    return {
        "query": (query or "").strip(),
        "mode": mode if mode in {"meaning", "exact", "regex"} else None,
        "target": (folder or "").strip().strip("/") or (file_name or "").strip() or None,
        "shelf": (shelf or "").strip().lower() or None,
    }

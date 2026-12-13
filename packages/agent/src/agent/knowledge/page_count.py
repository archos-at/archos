from __future__ import annotations

from typing import Any


def page_number(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        page = int(value)
    except TypeError, ValueError:
        return None
    return page if page >= 1 else None

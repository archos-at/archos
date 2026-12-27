from __future__ import annotations

import re
from zoneinfo import ZoneInfo
from zoneinfo import ZoneInfoNotFoundError


def strings_of(value: object) -> tuple[str, ...]:
    return tuple(item for item in value if isinstance(item, str)) if isinstance(value, list) else ()


def text_of(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


def day_of(value: object) -> str | None:
    return value if isinstance(value, str) and _ISO_DAY.fullmatch(value) else None


def time_zone_of(value: object) -> ZoneInfo | None:
    try:
        return ZoneInfo(value) if isinstance(value, str) and value else None
    except ZoneInfoNotFoundError, ValueError, OSError:
        return None


def public_url_of(value: object) -> str | None:
    text = text_of(value)
    return text if text and text.startswith("https://") and len(text) <= 2000 else None

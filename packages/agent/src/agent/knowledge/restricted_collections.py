from __future__ import annotations

import re
from collections.abc import Iterable

from agent.common.source_kinds import PERSONAL_SHELF_COLLECTION_PREFIX

_RESTRICTED_NAME = re.compile(r"^(?P<base>.+)_r[0-9a-f]{12}$", re.IGNORECASE)

PERSONAL_SHELF_COLLECTION = re.compile(
    re.escape(PERSONAL_SHELF_COLLECTION_PREFIX) + r"org_[A-Za-z0-9-]+__user_[A-Za-z0-9_-]+"
)


def is_personal_shelf_collection(name: str | None) -> bool:
    return bool(name) and PERSONAL_SHELF_COLLECTION.fullmatch(name.strip()) is not None


def is_restricted_collection(name: str | None) -> bool:
    return bool(name) and (_RESTRICTED_NAME.match(name.strip()) is not None or is_personal_shelf_collection(name))


def base_collection_of(name: str) -> str:
    match = _RESTRICTED_NAME.match(name.strip())
    return match.group("base") if match else name


def restricted_collections_in(names: Iterable[str | None] | None) -> list[str]:
    return [name for name in names or () if is_restricted_collection(name)]

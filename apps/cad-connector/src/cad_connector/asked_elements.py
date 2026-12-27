from collections.abc import Iterable

FLOOR_PLAN = [{"databaseId": {"guid": "d5d16dd4-093f-4674-895d-410d634d8c7e"}}]


def as_elements(guids: Iterable[str]) -> list[dict]:
    return [{"elementId": {"guid": guid}} for guid in guids]

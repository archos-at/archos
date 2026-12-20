from __future__ import annotations

import hashlib
import threading
from collections.abc import Mapping
from typing import Any

from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.symbol_groups import Group

KINDS = "sheet_kinds"
SORTING = "kept_sorting"
UNSAVED = "kept_sorting_unsaved"
SORTING_TURN = "kept_sorting_turn"
NOTHING = "nothing to count"
MAX_KEPT_KINDS = 80
MAX_KEPT_GROUPS = 600
MAX_NAME_CHARS = 60
MAX_LOOKS_CHARS = 200
ROLES = ("counted", "asked", "mark")

Shares = Mapping[str, float]

_TURNS = threading.Lock()


def fingerprint(group: Group) -> str:
    places = ";".join(",".join(f"{value:.1f}" for value in box) for box in sorted(group.members))
    return hashlib.sha256(places.encode()).hexdigest()[:32]


def one_at_a_time(sheet: Sheet) -> threading.RLock:
    with _TURNS:
        return sheet.memo.setdefault(SORTING_TURN, threading.RLock())


def shares(sheet: Sheet) -> dict[str, Shares]:
    return sheet.memo.setdefault(SORTING, {})


def update(sheet: Sheet, answered: Mapping[str, Shares]) -> None:
    if answered:
        shares(sheet).update(answered)
        sheet.memo[UNSAVED] = True


def changed(sheet: Sheet) -> None:
    sheet.memo[UNSAVED] = True


def saved(sheet: Sheet) -> None:
    sheet.memo[UNSAVED] = False


def _share(value: Any) -> float | None:
    return float(value) if isinstance(value, int | float) and 0 <= value <= 1 else None


def _kinds(plain: Any) -> dict[str, list[tuple[str, str]]]:
    roles: dict[str, list[tuple[str, str]]] = {role: [] for role in ROLES}
    for entry in plain if isinstance(plain, list) else ():
        if isinstance(entry, Mapping) and entry.get("role") in ROLES and isinstance(entry.get("name"), str):
            looks = entry.get("looks")
            roles[entry["role"]].append((entry["name"], looks if isinstance(looks, str) else entry["name"]))
    return roles


def _groups(plain: Any) -> dict[str, Shares]:
    kept: dict[str, Shares] = {}
    for entry in plain if isinstance(plain, list) else ():
        if not isinstance(entry, Mapping) or not isinstance(entry.get("fingerprint"), str):
            continue
        said = entry.get("shares") if isinstance(entry.get("shares"), Mapping) else {}
        found = {str(name): share for name, value in said.items() if (share := _share(value)) is not None}
        nothing = _share(entry.get("nothing"))
        kept[entry["fingerprint"]] = {**found, **({NOTHING: nothing} if nothing is not None else {})}
    return kept


def restore(sheet: Sheet, plain: Any, kinds_from: Any) -> None:
    if SORTING in sheet.memo or not isinstance(plain, Mapping):
        return
    roles = _kinds(plain.get("kinds"))
    if KINDS not in sheet.memo and any(roles.values()):
        sheet.memo[KINDS] = kinds_from(roles)
    sheet.memo[SORTING] = _groups(plain.get("groups"))


def _named(kinds: Any) -> list[dict[str, str]]:
    if kinds is None:
        return []
    listed = [
        *(("counted", name) for name in kinds.counted),
        *(("asked", name) for name in kinds.asked),
        *(("mark", name) for name in kinds.marks),
    ]
    return [
        {
            "name": inert(name, MAX_NAME_CHARS),
            "looks": inert(kinds.looks.get(name, name), MAX_LOOKS_CHARS),
            "role": role,
        }
        for role, name in listed[:MAX_KEPT_KINDS]
    ]


def unsaved(sheet: Sheet) -> dict[str, Any] | None:
    if not sheet.memo.get(UNSAVED):
        return None
    kinds = _named(sheet.memo.get(KINDS))
    names = {kind["name"] for kind in kinds}
    groups = [
        {
            "fingerprint": key,
            "nothing": float(said.get(NOTHING, 0.0)),
            "shares": {name: float(share) for name, share in said.items() if name in names},
        }
        for key, said in list(shares(sheet).items())[:MAX_KEPT_GROUPS]
    ]
    return {"kinds": kinds, "groups": groups}

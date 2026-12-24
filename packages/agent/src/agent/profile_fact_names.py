from __future__ import annotations

import json
import re
from collections.abc import Iterable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any
from typing import Literal

from agent.profile_names import normalize_profile_key

PROFILE_FACT_NAMES_PATH = Path(__file__).with_name("profile_fact_names.json")

Scope = Literal["project", "procedure", "building", "zone"]


@dataclass(frozen=True)
class FactValue:
    type: str
    options: tuple[str, ...] = ()
    word: str | None = None

    def shown(self) -> str:
        if self.type == "boolean":
            return "true|false"
        if self.type == "day":
            return "YYYY-MM-DD" + (f"|{self.word}" if self.word else "")
        if self.type == "one_of":
            return "|".join(self.options)
        if self.type == "list_of":
            return "[" + "|".join(self.options) + "]"
        return self.type


@dataclass(frozen=True)
class ProfileFact:
    name: str
    scope: Scope
    key: str
    value: FactValue
    uses: tuple[str, ...] = ()
    derived_from: tuple[str, ...] = ()


@dataclass(frozen=True)
class ProfileFactNames:
    building_prefix: str
    procedures: tuple[str, ...]
    facts: tuple[ProfileFact, ...]

    def named(self, name: str) -> ProfileFact | None:
        return next((fact for fact in self.facts if fact.name == name), None)

    def form(self, fact: ProfileFact) -> str:
        building = f"{self.building_prefix}N"
        return {
            "project": fact.name,
            "procedure": f"{fact.name}@{'|'.join(self.procedures)}",
            "building": f"{fact.name}@{building}",
            "zone": f"{fact.name}@{building}@<use>",
        }[fact.scope]

    def reads(self, fact: ProfileFact, scopes: list[str]) -> bool:
        if fact.scope == "project":
            return not scopes
        if fact.scope == "procedure":
            return len(scopes) == 1 and scopes[0] in self.procedures
        building = re.fullmatch(rf"{re.escape(self.building_prefix)}[1-9]\d*", scopes[0]) if scopes else None
        if fact.scope == "building":
            return len(scopes) == 1 and building is not None
        return len(scopes) == 2 and building is not None and scopes[1] in fact.uses


def _fact(raw: dict[str, Any]) -> ProfileFact:
    value = raw["value"]
    return ProfileFact(
        name=raw["name"],
        scope=raw["scope"],
        key=raw["key"],
        value=FactValue(type=value["type"], options=tuple(value.get("options", ())), word=value.get("or")),
        uses=tuple(raw.get("uses", ())),
        derived_from=tuple(raw.get("derivedFrom", ())),
    )


@cache
def profile_fact_names() -> ProfileFactNames:
    raw = json.loads(PROFILE_FACT_NAMES_PATH.read_text(encoding="utf-8"))
    return ProfileFactNames(
        building_prefix=raw["buildingPrefix"],
        procedures=tuple(raw["procedures"]),
        facts=tuple(_fact(fact) for fact in raw["facts"]),
    )


def profile_fact(name: str) -> ProfileFact:
    fact = profile_fact_names().named(name)
    if fact is None:
        raise KeyError(f"{name!r} is no fact the workspace reads: see {PROFILE_FACT_NAMES_PATH.name}")
    return fact


def fact_form(name: str) -> str:
    return profile_fact_names().form(profile_fact(name))


def fact_key_refusal(key: str) -> str | None:
    names = profile_fact_names()
    name, *scopes = normalize_profile_key(key).split("@")
    fact = names.named(name)
    if fact is None:
        return f"'{name}' is no fact the workspace reads: use a key from the list the path names"
    if names.reads(fact, scopes):
        return None
    uses = f" for a use of {'|'.join(fact.uses)}" if fact.scope == "zone" else ""
    return f"the workspace reads {fact.name} as {names.form(fact)}{uses}, e.g. {fact.key}; '{key}' is not that"


def _listed(facts: Iterable[ProfileFact]) -> str:
    groups: dict[str, list[str]] = {}
    for fact in facts:
        groups.setdefault(fact.value.shown(), []).append(fact.name)
    return "; ".join(f"{', '.join(names)}: {shown}" for shown, names in groups.items())


def _zones(facts: list[ProfileFact]) -> str:
    every_use = max((len(fact.uses) for fact in facts), default=0)
    by_use: dict[str, list[ProfileFact]] = {}
    for fact in facts:
        by_use.setdefault("any use" if len(fact.uses) == every_use else ", ".join(fact.uses), []).append(fact)
    return " ".join(f"({use}) {_listed(group)}." for use, group in by_use.items())


def render_profile_fact_names() -> str:
    names = profile_fact_names()
    asked = [fact for fact in names.facts if not fact.derived_from]

    def of(scope: Scope) -> list[ProfileFact]:
        return [fact for fact in asked if fact.scope == scope]

    building = f"@{names.building_prefix}N"
    derived = "; ".join(
        f"{names.form(fact)} ({fact.value.shown()}) from {', '.join(fact.derived_from)}"
        for fact in names.facts
        if fact.derived_from
    )
    return (
        f"Of the project, <name>: {_listed(of('project'))}. "
        f"Of a building, <name>{building} with N its number: {_listed(of('building'))}. "
        f"Of a use the building has, <name>{building}@<use>: {_zones(of('zone'))} "
        f"Of the procedure, <name>@{'|'.join(names.procedures)}: {_listed(of('procedure'))}. "
        f"Derived by the workspace, so propose what it is derived from: {derived}."
    )

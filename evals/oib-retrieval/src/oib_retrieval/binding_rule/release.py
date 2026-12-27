from __future__ import annotations

import functools
import gzip
import json
import operator
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext

ROOT = Path(__file__).resolve().parents[5]
RELEASES = ROOT / "apps" / "workspace" / "config" / "knowledge-releases"
SCOPES = ROOT / "configs" / "knowledge-packs" / "at-scopes.json"
COUNTRY = "AT"
OPERATORS = {
    "in": lambda item, items: item in items,
    "!": operator.not_,
    "or": lambda *values: any(values),
    "and": lambda *values: all(values),
    ">": operator.gt,
    ">=": operator.ge,
    "<": operator.lt,
    "<=": operator.le,
    "==": operator.eq,
}


class _Open(Exception):
    pass


@dataclass(frozen=True)
class LawText:
    file_name: str
    edition: str
    doc_class: str
    display_title: str | None = None


def _edition_id(key: str) -> str:
    return f"edition:{key}"


@functools.cache
def _bundle() -> tuple[dict[str, Any], dict[str, Any]]:
    manifest = json.loads((RELEASES / "manifest.json").read_text(encoding="utf-8"))
    entry = next(bundle for bundle in manifest["bundles"] if bundle["countryId"] == COUNTRY)
    with gzip.open(RELEASES / entry["file"]) as packed:
        return entry, json.load(packed)


def law_texts() -> list[LawText]:
    entry, release = _bundle()
    return [
        LawText(
            record["corpusFile"],
            record["editionKey"],
            entry["texts"][record["corpusFile"]]["docClass"],
            entry["texts"][record["corpusFile"]].get("displayTitle"),
        )
        for record in release["records"]
        if record["type"] == "manifestation" and record["corpusFile"] in entry["texts"]
    ]


def _in_force(record: dict[str, Any], on: str) -> bool:
    return (record["validFrom"] or on) <= on < (record["validTo"] or "9999")


def binding_editions(territory: str, on: date) -> frozenset[str]:
    records = _bundle()[1]["records"]
    here = {record["key"] for record in records if record["type"] == "work" and territory in record["territoryIds"]}
    return frozenset(
        record["to"]["key"]
        for record in records
        if record["type"] == "relation"
        and record["relationType"] == "makes_binding"
        and record["from"]["key"] in here
        and _in_force(record, on.isoformat())
    )


def _works_interpreted() -> dict[str, str]:
    return {
        record["from"]["key"]: record["to"]["key"]
        for record in _bundle()[1]["records"]
        if record["type"] == "relation" and record["relationType"] == "interprets"
    }


def _editions() -> dict[str, dict[str, Any]]:
    return {record["key"]: record for record in _bundle()[1]["records"] if record["type"] == "edition"}


def _current_edition(work: str, issued: str) -> str | None:
    earlier = [
        edition for edition in _editions().values() if edition["workKey"] == work and edition["issuedOn"] <= issued
    ]
    return max(earlier, key=lambda edition: edition["issuedOn"])["key"] if earlier else None


def edition_roles(territory: str, on: date) -> dict[str, str]:
    binding = binding_editions(territory, on)
    interpreted = _works_interpreted()
    roles = dict.fromkeys(binding, "binding")
    for key, edition in _editions().items():
        work = interpreted.get(edition["workKey"])
        if work is None:
            roles.setdefault(key, "information")
        elif _current_edition(work, edition["issuedOn"]) in binding:
            roles[key] = "interpretation"
    return roles


@functools.cache
def _scoped_editions() -> dict[str, dict[str, Any]]:
    pack = json.loads(SCOPES.read_text(encoding="utf-8"))
    return {record["key"]: record for record in pack["records"] if record.get("appliesWhen")}


def scopes() -> dict[str, dict[str, Any]]:
    return {key: record["appliesWhen"] for key, record in _scoped_editions().items()}


def scope_terms(key: str) -> tuple[str, ...]:
    return tuple(_scoped_editions().get(key, {}).get("scopeTerms", ()))


def _value(expression: Any, facts: dict[str, Any]) -> Any:
    if not isinstance(expression, dict):
        return expression
    ((name, argument),) = expression.items()
    if name == "var":
        if argument not in facts:
            raise _Open(argument)
        return facts[argument]
    arguments = argument if isinstance(argument, list) else [argument]
    return OPERATORS[name](*(_value(each, facts) for each in arguments))


def applies(table: dict[str, Any], facts: dict[str, Any]) -> bool | None:
    try:
        row = next((row for row in table["rows"] if _value(row["when"], facts)), None)
    except _Open:
        return None
    return None if row is None else bool(row["then"])


def _interpreted(key: str, role: str) -> str | None:
    edition = _editions()[key]
    work = _works_interpreted().get(edition["workKey"])
    return _current_edition(work, edition["issuedOn"]) if role == "interpretation" and work else None


def _use(key: str, role: str, verdict: bool | None) -> EditionUse:
    edition = _editions()[key]
    work = _works()[edition["workKey"]]
    interpreted = _interpreted(key, role)
    return EditionUse(
        work_id=f"work:{edition['workKey']}",
        edition_id=_edition_id(key),
        role=role,
        via="territory",
        title=work.get("title"),
        designation=work.get("designation"),
        edition_label=edition.get("label"),
        scope_unsettled=verdict is None,
        related_edition_id=_edition_id(interpreted) if interpreted else None,
        scope_terms=scope_terms(key),
    )


def _works() -> dict[str, dict[str, Any]]:
    return {record["key"]: record for record in _bundle()[1]["records"] if record["type"] == "work"}


def site_context(territory: str, on: date, building: dict[str, Any] | None = None) -> KnowledgeContext:
    facts = building or {}
    verdicts = {key: applies(table, facts) for key, table in scopes().items()}
    judged = [
        (key, role, verdicts.get(_interpreted(key, role) or key, True))
        for key, role in sorted(edition_roles(territory, on).items())
    ]
    uses = tuple(_use(key, role, verdict) for key, role, verdict in judged if verdict is not False)
    return KnowledgeContext(
        gate="core",
        site_country=COUNTRY,
        retrieval_countries=frozenset({COUNTRY}),
        uses=uses,
        editions=editions_held(on),
    )


def _bindings_on(on: date) -> dict[str, list[EditionBinding]]:
    works, held = _works(), {}
    for record in _bundle()[1]["records"]:
        if record["type"] != "relation" or record["relationType"] != "makes_binding":
            continue
        law = works[record["from"]["key"]]
        if _in_force(record, on.isoformat()):
            stated = [
                EditionBinding(territory, f"work:{law['key']}", law["title"], since=record["validFrom"])
                for territory in law["territoryIds"]
            ]
            held.setdefault(record["to"]["key"], []).extend(stated)
    return held


def editions_held(on: date) -> tuple[EditionBindings, ...]:
    records = _bundle()[1]["records"]
    editions, works, interpreted = _editions(), _works(), _works_interpreted()
    bound = {
        editions[record["to"]["key"]]["workKey"]
        for record in records
        if record["type"] == "relation" and record["relationType"] == "makes_binding"
    }
    bindings = _bindings_on(on)
    held = []
    for key, edition in sorted(editions.items()):
        work, target = works[edition["workKey"]], interpreted.get(edition["workKey"])
        interprets = _current_edition(target, edition["issuedOn"]) if target in bound else None
        if edition["workKey"] in bound or interprets:
            held.append(
                EditionBindings(
                    _edition_id(key),
                    edition.get("label") or key,
                    tuple(bindings.get(key, ())),
                    designation=work.get("designation"),
                    title=work.get("title") or "",
                    interprets=_edition_id(interprets) if interprets else None,
                )
            )
    return tuple(held)


def release_mark(text: LawText) -> dict[str, Any]:
    return {
        "country_id": COUNTRY,
        "knowledge_edition_id": _edition_id(text.edition),
        "licence_class": "public_open",
        "released": True,
    }


def unedited_mark() -> dict[str, Any]:
    return {"country_id": COUNTRY, "licence_class": "public_open", "released": True}

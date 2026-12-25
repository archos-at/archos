from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import fields
from dataclasses import replace
from typing import Any
from typing import Literal

from pydantic import Field
from pydantic import model_validator

from public_sources.access.base import AccessConfig
from public_sources.access.base import AccessError
from public_sources.access.base import AccessType
from public_sources.access.base import Fetched
from public_sources.access.base import SearchHit
from public_sources.access.base import SearchResult
from public_sources.access.base import Strict
from public_sources.access.base import Table
from public_sources.access.base import if_changed_since
from public_sources.access.base import placeholders
from public_sources.access.base import render

NAMED_PATTERNS: dict[str, str] = {
    "date": r"\d{4}-\d{2}-\d{2}",
    "compact_date": r"\d{8}",
    "language": r"[a-z]{2}",
    "eli_path": r"[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*",
}


class SparqlQuery(Strict):
    endpoint: str
    query: str


class Sparql(SparqlQuery):
    binding: str = "file"
    version_binding: str = ""


class ElIConfig(AccessConfig):
    eli: str
    resolve: Literal["direct", "sparql"] = "direct"
    sparql: Sparql | None = None
    search: SparqlQuery | None = None
    args: dict[str, str]
    defaults: dict[str, str] = Field(default_factory=dict)
    tables: dict[str, Table] = Field(default_factory=dict)
    version_arg: str = ""

    def urls(self) -> list[str]:
        return [self.eli.split("{", 1)[0], *(asked.endpoint for asked in (self.sparql, self.search) if asked)]

    @model_validator(mode="after")
    def _templates_are_bounded(self) -> ElIConfig:
        if self.resolve == "sparql" and self.sparql is None:
            raise ValueError("resolve: sparql needs a 'sparql' block")
        templates = [self.eli, *(asked.query for asked in (self.sparql, self.search) if asked)]
        refs = [ref for template in templates for ref in placeholders(template)]
        undeclared = sorted({name if arg is None else arg for name, arg in refs} - set(self.args))
        if undeclared:
            raise ValueError(f"template arguments {undeclared} have no declared pattern in 'args'")
        unknown = sorted({name for name, arg in refs if arg is not None} - set(self.tables))
        if unknown:
            raise ValueError(f"template refers to unknown tables {unknown}")
        return self


def _pattern(spec: str) -> re.Pattern[str]:
    return re.compile(NAMED_PATTERNS.get(spec, spec))


_HIT_FIELDS = {hit_field.name for hit_field in fields(SearchHit)} - {"metadata"}


class HttpEli(AccessType):
    served_operations = ("expression",)
    name = "http_eli"
    config_model = ElIConfig

    @classmethod
    def operations_of(cls, config: ElIConfig) -> tuple[str, ...]:
        return (*cls.served_operations, "search") if config.search else cls.served_operations

    def url(self, operation: str, args: Mapping[str, Any], *, base_url: str | None = None) -> str:
        return base_url or self._searched(operation).endpoint

    def params(self, operation: str, args: Mapping[str, Any]) -> dict[str, str]:
        declared = {name: value for name, value in args.items() if name in self.config.args}
        return {"query": render(self._searched(operation).query, self.arguments(declared), self.config.tables)}

    def _searched(self, operation: str) -> SparqlQuery:
        if operation != "search" or self.config.search is None:
            raise AccessError(f"{self.source.id}: no operation {operation!r}")
        return self.config.search

    def hits(self, payload: Any, engine) -> SearchResult:
        return SearchResult(hits=tuple(_hit(row) for row in _rows(payload, self.source.id)))

    def arguments(self, args: Mapping[str, Any]) -> dict[str, str]:
        merged = {**self.config.defaults, **{k: str(v) for k, v in args.items() if v not in (None, "")}}
        unknown = sorted(set(merged) - set(self.config.args))
        if unknown:
            raise AccessError(f"{self.source.id}: undeclared arguments {unknown}")
        for name, value in merged.items():
            if not _pattern(self.config.args[name]).fullmatch(value):
                raise AccessError(f"{self.source.id}: argument {name}={value!r} does not match its pattern")
        derived = {f"{k}_compact": v.replace("-", "") for k, v in merged.items() if self.config.args[k] == "date"}
        return {**derived, **merged}

    def expression_uri(self, args: Mapping[str, Any]) -> str:
        return render(self.config.eli, self.arguments(args), self.config.tables)

    def sparql_query(self, args: Mapping[str, Any]) -> str:
        if self.config.sparql is None:
            raise AccessError(f"{self.source.id}: no sparql resolver configured")
        return render(self.config.sparql.query, self.arguments(args), self.config.tables)

    async def fetch(self, client, operation: str, args: Mapping[str, Any]) -> Fetched:
        if operation == "search":
            headers = {"Accept": "application/json"}
            return await self._get(
                client, self.url(operation, args), params=self.params(operation, args), headers=headers
            )
        if operation != "expression":
            raise AccessError(f"{self.source.id}: http_eli serves the 'expression' operation, not {operation!r}")
        condition = if_changed_since(args)
        args = {name: value for name, value in args.items() if name != "etag"}
        if self.config.resolve == "direct":
            fetched = await self._get(client, self.expression_uri(args), headers=condition)
            version = self.arguments(args).get(self.config.version_arg, "") if self.config.version_arg else ""
            return _with_version(fetched, version)
        file_url, version = await self._resolve_sparql(client, args)
        return _with_version(await self._get(client, file_url, headers=condition), version)

    async def _resolve_sparql(self, client, args: Mapping[str, Any]) -> tuple[str, str]:
        sparql = self.config.sparql
        assert sparql is not None
        self.source.require_allowed(sparql.endpoint)
        response = await client.post(
            sparql.endpoint,
            data={"query": self.sparql_query(args)},
            headers={"Accept": "application/sparql-results+json"},
        )
        if response.status_code >= 400:
            raise AccessError(f"{self.source.id}: SPARQL endpoint answered HTTP {response.status_code}")
        return _first_binding(response.content, sparql.binding, sparql.version_binding, self.source.id)


def _rows(payload: Any, source_id: str) -> list[dict[str, str]]:
    try:
        rows = payload["results"]["bindings"]
        return [{name: str(bound.get("value", "")) for name, bound in row.items()} for row in rows]
    except (KeyError, TypeError, AttributeError) as exc:
        raise AccessError(f"{source_id}: SPARQL answer is not a result set") from exc


def _hit(row: dict[str, str]) -> SearchHit:
    own = {name: value for name, value in row.items() if name in _HIT_FIELDS}
    return SearchHit(**own, metadata={name: value for name, value in row.items() if name not in _HIT_FIELDS})


def _first_binding(body: bytes, binding: str, version_binding: str, source_id: str) -> tuple[str, str]:
    try:
        payload = json.loads(body)
    except ValueError as exc:
        raise AccessError(f"{source_id}: SPARQL answer is not a result set") from exc
    for row in _rows(payload, source_id):
        if row.get(binding):
            return row[binding], row.get(version_binding, "")
    raise AccessError(f"{source_id}: no manifestation found for this expression")


def _with_version(fetched: Fetched, version: str) -> Fetched:
    return replace(fetched, version=version) if version else fetched

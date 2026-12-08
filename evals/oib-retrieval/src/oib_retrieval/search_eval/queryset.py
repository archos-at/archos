from __future__ import annotations

import json
import re
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Any

from oib_retrieval import corpus

CATEGORIES = ("law_lookup", "everyday_vs_terms", "project_files", "plans_drawings", "no_answer")
SEARCH_ARGUMENTS = frozenset(
    {"path", "doc_class", "title_contains", "file_name", "folder", "group_by", "shelf", "match", "stemmed"}
)

_INVISIBLE = re.compile("[\u00ad\ufffe\u200b]")
_LINE_BREAK_HYPHEN = re.compile(r"(?<=[a-zäöüß])- (?=[a-zäöüß])")
_SPACE = re.compile(r"\s+")


def normalized(text: str) -> str:
    text = _SPACE.sub(" ", _INVISIBLE.sub("", text or "")).casefold()
    return _LINE_BREAK_HYPHEN.sub("", text).replace("ʼ", "'").replace("’", "'")


@dataclass(frozen=True)
class Answer:
    files: tuple[str, ...]
    patterns: tuple[re.Pattern[str], ...]

    def answered_by(self, file_name: str, text: str) -> bool:
        if file_name not in self.files:
            return False
        body = normalized(text)
        return all(pattern.search(body) for pattern in self.patterns)

    def describe(self) -> str:
        files = " | ".join(self.files)
        return f"{files} ~ {' & '.join(p.pattern for p in self.patterns) or '(any passage)'}"


@dataclass(frozen=True)
class Query:
    id: str
    category: str
    query: str
    source: str
    relevant: tuple[Answer, ...]
    args: dict[str, Any] = field(default_factory=dict)
    pair: str | None = None
    note: str | None = None

    @property
    def answerable(self) -> bool:
        return bool(self.relevant)


def queries_path() -> Path:
    return corpus.package_root() / "fixtures" / "search_eval" / "queries.json"


def _answer(row: dict[str, Any]) -> Answer:
    files = row["file"] if isinstance(row["file"], list) else [row["file"]]
    return Answer(
        files=tuple(files), patterns=tuple(re.compile(pattern.casefold()) for pattern in row.get("match", []))
    )


def load_queries(path: Path | None = None) -> list[Query]:
    payload = json.loads((path or queries_path()).read_text(encoding="utf-8"))
    queries = [
        Query(
            id=row["id"],
            category=row["category"],
            query=row["query"],
            source=row["source"],
            relevant=tuple(_answer(unit) for unit in row["relevant"]),
            args=dict(row.get("args") or {}),
            pair=row.get("pair"),
            note=row.get("note"),
        )
        for row in payload["queries"]
    ]
    problems = query_set_problems(queries)
    if problems:
        raise ValueError("search eval query set is malformed: " + "; ".join(problems))
    return queries


def query_set_problems(queries: list[Query]) -> list[str]:
    problems: list[str] = []
    ids = [query.id for query in queries]
    problems += [f"duplicate id {qid}" for qid in sorted({qid for qid in ids if ids.count(qid) > 1})]
    for query in queries:
        if query.category not in CATEGORIES:
            problems.append(f"{query.id}: unknown category {query.category!r}")
        if (query.category == "no_answer") == query.answerable:
            problems.append(f"{query.id}: a no_answer query has no relevant units, every other query has some")
        unknown = set(query.args) - SEARCH_ARGUMENTS
        if unknown:
            problems.append(f"{query.id}: unknown search arguments {sorted(unknown)}")
        if not (query.source == "modelled" or query.source.startswith("langfuse:")):
            problems.append(f"{query.id}: source must be modelled or langfuse:<trace>/<observation>")
    pairs: dict[str, list[Query]] = {}
    for query in queries:
        if query.pair:
            pairs.setdefault(query.pair, []).append(query)
    for pair, members in sorted(pairs.items()):
        if len(members) != 2 or members[0].relevant != members[1].relevant:
            problems.append(f"pair {pair}: needs exactly two queries with the same relevant units")
    return problems

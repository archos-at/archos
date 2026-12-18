from __future__ import annotations

import json
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

QUESTIONS_PATH = Path(__file__).resolve().parents[3] / "fixtures" / "binding_rule_questions.json"

KINDS = ("rule", "special_part", "definition", "notes", "reason", "other_edition", "project", "change")


@dataclass(frozen=True)
class Question:
    id: str
    kind: str
    query: str
    site: str
    answers: frozenset[str]
    building: tuple[tuple[str, Any], ...] = ()


@dataclass(frozen=True)
class ProjectPassage:
    file_name: str
    document_type: str | None
    place: str
    title: str
    text: str

    @property
    def key(self) -> str:
        return place_key(self.file_name, self.place)


def place_key(document: str, place: str | None) -> str:
    return f"{document}#{place or ''}"


def load(path: Path = QUESTIONS_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _facts(raw: Mapping[str, Any]) -> tuple[tuple[str, Any], ...]:
    return tuple(sorted((key, tuple(value) if isinstance(value, list) else value) for key, value in raw.items()))


def questions(fixture: Mapping[str, Any]) -> list[Question]:
    return [
        Question(raw["id"], raw["kind"], raw["query"], site, frozenset(answers), _facts(raw.get("building", {})))
        for raw in fixture["questions"]
        for site, answers in raw["answers"].items()
    ]


def project_passages(fixture: Mapping[str, Any]) -> list[ProjectPassage]:
    return [
        ProjectPassage(
            document["file_name"], document["document_type"], passage["place"], passage["title"], passage["text"]
        )
        for document in fixture["project_documents"]
        for passage in document["passages"]
    ]


def change_documents(fixture: Mapping[str, Any]) -> list[str]:
    return list(fixture.get("change_documents", ()))


def change_key(file_name: str) -> str:
    return place_key(file_name, None)


def first_rank(places: Sequence[str], answers: frozenset[str]) -> int | None:
    return next((rank for rank, place in enumerate(places, start=1) if place in answers), None)

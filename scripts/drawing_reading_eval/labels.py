from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Any

import yaml

from scripts.drawing_reading_eval import source

LABELS = source.REPO_ROOT / "tests" / "fixtures" / "drawing_reading" / "pages.yaml"
CATEGORIES = {
    "floor_plan": "vector floor plans",
    "section_elevation": "vector sections, elevations, details",
    "site_plan": "vector site and figure-ground plans",
    "scan": "scanned or raster plans, no text layer",
    "photo": "photographs",
    "text_with_picture": "text pages with a drawing or pictures",
    "table": "tables and schedules",
    "form": "forms",
    "text": "text pages (the gate rightly skips them)",
}
SOURCES = ("layer", "picture")
EXPECTED = {"kind": "PageKind", "view": "View", "storey": "Storey"}
FACT_ID = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


@dataclass(frozen=True)
class Fact:
    id: str
    claim: str
    source: str
    any: tuple[Any, ...] | None

    @property
    def judged(self) -> bool:
        return self.any is None


@dataclass(frozen=True)
class Page:
    doc: str
    page: int
    category: str
    expect: dict[str, tuple[str, ...]]
    facts: tuple[Fact, ...] = field(default_factory=tuple)

    @property
    def key(self) -> str:
        return f"{self.doc}#{self.page}"

    @property
    def short(self) -> str:
        return f"{self.doc[:8]} p{self.page}"

    @property
    def picture_facts(self) -> tuple[Fact, ...]:
        return tuple(fact for fact in self.facts if fact.source == "picture")


class LabelError(ValueError):
    pass


def _fact(where: str, raw: dict[str, Any]) -> Fact:
    if set(raw) - {"id", "claim", "from", "any"} or not {"id", "claim", "from"} <= set(raw):
        raise LabelError(f"{where}: a fact has id, claim, from and optionally any, not {sorted(raw)}")
    if not FACT_ID.match(raw["id"]):
        raise LabelError(f"{where}: fact id {raw['id']!r} is not kebab-case")
    if raw["from"] not in SOURCES:
        raise LabelError(f"{where} {raw['id']}: from is one of {SOURCES}")
    alternatives = raw.get("any")
    if alternatives is not None and (
        not alternatives or not all(isinstance(one, str) or (isinstance(one, list) and one) for one in alternatives)
    ):
        raise LabelError(f"{where} {raw['id']}: any lists strings or non-empty lists of strings")
    if raw["from"] == "layer" and alternatives is None:
        raise LabelError(f"{where} {raw['id']}: a layer fact names the strings the text layer holds (any)")
    settled = tuple(tuple(one) if isinstance(one, list) else one for one in alternatives) if alternatives else None
    return Fact(raw["id"], raw["claim"], raw["from"], settled)


def _expect(where: str, raw: dict[str, Any]) -> dict[str, tuple[str, ...]]:
    if set(raw) - set(EXPECTED):
        raise LabelError(f"{where}: expect names only {sorted(EXPECTED)}")
    allowed = {key: source.enum_variants(source.LOOK, enum) for key, enum in EXPECTED.items()}
    for key, values in raw.items():
        if not values or set(values) - set(allowed[key]):
            raise LabelError(f"{where}: expect.{key} {values} is not among Look's {allowed[key]}")
    return {key: tuple(values) for key, values in raw.items()}


def _page(raw: dict[str, Any]) -> Page:
    where = f"{raw.get('doc')} p{raw.get('page')}"
    uuid.UUID(str(raw["doc"]))
    if raw["category"] not in CATEGORIES:
        raise LabelError(f"{where}: category is one of {sorted(CATEGORIES)}")
    facts = tuple(_fact(where, fact) for fact in raw.get("facts") or ())
    if len({fact.id for fact in facts}) != len(facts):
        raise LabelError(f"{where}: fact ids repeat")
    return Page(str(raw["doc"]), int(raw["page"]), raw["category"], _expect(where, raw.get("expect") or {}), facts)


def load(path: Path = LABELS) -> list[Page]:
    pages = [_page(raw) for raw in yaml.safe_load(path.read_text(encoding="utf-8"))["pages"]]
    if len({page.key for page in pages}) != len(pages):
        raise LabelError("a page is labelled twice")
    return pages

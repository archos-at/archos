from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from scripts.drawing_reading_eval.labels import CATEGORIES
from scripts.drawing_reading_eval.labels import Fact
from scripts.drawing_reading_eval.labels import Page

PROD = "prod"
FOLDS = str.maketrans(
    {
        "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "²": "2", "³": "3", " ": " ",
        "’": "'", "‘": "'", "′": "'", "´": "'", "`": "'", "″": '"', "“": '"', "”": '"', "„": '"',
        "–": "-", "—": "-", "‑": "-", "−": "-",
    }
)  # fmt: skip


def fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower().translate(FOLDS))
    text = "".join(char for char in text if not unicodedata.combining(char))
    text = re.sub(r"(?<=\d),(?=\d)", ".", text)
    text = re.sub(r"(?<=\d)\s*:\s*(?=\d)", ":", text)
    return re.sub(r"\s+", " ", text)


def holds(folded: str, alternatives: Iterable[Any]) -> bool:
    return any(
        fold(one) in folded if isinstance(one, str) else all(fold(part) in folded for part in one)
        for one in alternatives
    )


@dataclass
class PageReads:
    page: Page
    own: str
    look: dict[str, Any]
    unread: str | None
    texts: dict[str, str | None]
    judged: dict[str, dict[str, bool]] = field(default_factory=dict)

    def said(self, system: str, fact: Fact) -> bool:
        text = self.texts.get(system)
        if not text:
            return False
        if fact.any is not None:
            return holds(fold(text), fact.any)
        return self.judged.get(system, {}).get(fact.id, False)

    def in_own_text(self, fact: Fact) -> bool:
        return fact.any is not None and holds(fold(self.own), fact.any)


@dataclass
class Tally:
    hit: int = 0
    of: int = 0

    def add(self, hit: bool) -> None:
        self.hit += int(hit)
        self.of += 1

    @property
    def share(self) -> float | None:
        return self.hit / self.of if self.of else None


@dataclass
class Row:
    pages: int = 0
    pictured: int = 0
    gate_misses: int = 0
    picture_facts: int = 0
    recall: dict[str, Tally] = field(default_factory=dict)
    same_pages: dict[str, Tally] = field(default_factory=dict)
    indexed: dict[str, Tally] = field(default_factory=dict)
    look: dict[str, Tally] = field(default_factory=dict)

    def tally(self, table: dict[str, Tally], name: str) -> Tally:
        return table.setdefault(name, Tally())


def behind_gate(system: str) -> str:
    return f"{system} behind the gate"


def _score_facts(row: Row, reads: PageReads, systems: list[str]) -> None:
    prod_read = reads.unread is None
    for fact in reads.page.facts:
        known = fact.source == "layer" and reads.in_own_text(fact)
        row.tally(row.indexed, PROD).add(known or reads.said(PROD, fact))
        for system in systems:
            row.tally(row.indexed, behind_gate(system)).add(known or (prod_read and reads.said(system, fact)))
        if fact.source != "picture":
            continue
        row.picture_facts += 1
        row.tally(row.recall, PROD).add(reads.said(PROD, fact))
        for system in systems:
            row.tally(row.recall, behind_gate(system)).add(prod_read and reads.said(system, fact))
            row.tally(row.recall, system).add(reads.said(system, fact))
        if prod_read:
            for system in [PROD, *systems]:
                row.tally(row.same_pages, system).add(reads.said(system, fact))


def _score_look(row: Row, reads: PageReads) -> None:
    for key, accepted in reads.page.expect.items():
        row.tally(row.look, key).add(reads.look.get(key) in accepted)


def summarise(all_reads: list[PageReads], systems: list[str]) -> dict[str, Row]:
    rows: dict[str, Row] = {category: Row() for category in CATEGORIES}
    rows["all"] = Row()
    for reads in all_reads:
        for row in (rows[reads.page.category], rows["all"]):
            row.pages += 1
            pictured = bool(reads.page.picture_facts)
            row.pictured += int(pictured)
            row.gate_misses += int(pictured and reads.unread is not None)
            _score_facts(row, reads, systems)
            _score_look(row, reads)
    return {name: row for name, row in rows.items() if row.pages}


@dataclass(frozen=True)
class Miss:
    page: Page
    fact: Fact
    why: str
    found_by: tuple[str, ...]


def misses(all_reads: list[PageReads], systems: list[str]) -> list[Miss]:
    found: list[Miss] = []
    for reads in all_reads:
        for fact in reads.page.picture_facts:
            if reads.said(PROD, fact):
                continue
            why = reads.unread or "read, but the read does not say it"
            found.append(Miss(reads.page, fact, why, tuple(system for system in systems if reads.said(system, fact))))
    return sorted(
        found, key=lambda miss: (miss.why.startswith("read"), -len(miss.found_by), miss.page.category, miss.page.key)
    )


def label_doubts(all_reads: list[PageReads]) -> list[str]:
    doubts: list[str] = []
    for reads in all_reads:
        for fact in reads.page.facts:
            if fact.source == "layer" and not reads.in_own_text(fact):
                doubts.append(f"{reads.page.short} {fact.id}: a layer fact the stored text layer does not hold")
            if fact.source == "picture" and reads.in_own_text(fact):
                doubts.append(f"{reads.page.short} {fact.id}: a picture fact the stored text layer holds")
    return doubts

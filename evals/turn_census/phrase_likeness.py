from __future__ import annotations

import json
import math
import re
from collections import Counter
from collections import defaultdict
from pathlib import Path

from fixture_bff import ROOT
from fixture_bff import _fold

PHRASES = ROOT / "apps" / "workspace" / "bff" / "agent-api" / "search-phrases.json"

GRAM_LENGTHS = (3, 4)
NEXT_PHRASES = 2
NEXT_PHRASES_WEIGHT = 0.3

_NOT_ALNUM = re.compile(r"[^a-z0-9]+")


def _grams(text: str) -> Counter[str]:
    grams: Counter[str] = Counter()
    for word in filter(None, _NOT_ALNUM.split(_fold(text))):
        padded = f" {word} "
        for length in GRAM_LENGTHS:
            grams.update(padded[at : at + length] for at in range(max(1, len(padded) - length + 1)))
    return grams


class PhraseLikeness:
    def __init__(self, summaries: dict[str, str], path: Path = PHRASES) -> None:
        phrases = json.loads(path.read_text(encoding="utf-8"))
        said = [
            (value, _grams(text))
            for value, summary in summaries.items()
            for text in (summary, *(text for texts in phrases.get(value, {}).values() for text in texts))
        ]
        self._count = len(said)
        self._holding = Counter(gram for _, grams in said for gram in grams)
        self._values = [value for value, _ in said]
        self._places: defaultdict[str, list[tuple[int, float]]] = defaultdict(list)
        for phrase, (_, grams) in enumerate(said):
            for gram, weight in self._unit(grams).items():
                self._places[gram].append((phrase, weight))

    def _unit(self, grams: Counter[str]) -> dict[str, float]:
        weighted = {
            gram: (1 + math.log(count)) * (math.log((1 + self._count) / (1 + self._holding[gram])) + 1)
            for gram, count in grams.items()
        }
        length = math.hypot(*weighted.values()) or 1
        return {gram: weight / length for gram, weight in weighted.items()}

    def similar(self, query: str) -> dict[str, list[float]]:
        by_phrase: defaultdict[int, float] = defaultdict(float)
        for gram, asked in self._unit(_grams(query)).items():
            for phrase, weight in self._places.get(gram, ()):
                by_phrase[phrase] += asked * weight
        by_value: defaultdict[str, list[float]] = defaultdict(list)
        for phrase, likeness in by_phrase.items():
            by_value[self._values[phrase]].append(likeness)
        return by_value


def likeness_of(similar: dict[str, list[float]], values: list[str]) -> tuple[float, float]:
    found = sorted((likeness for value in values for likeness in similar.get(value, ())), reverse=True)
    nearest = found[0] if found else 0.0
    return nearest, nearest + NEXT_PHRASES_WEIGHT * sum(found[1 : 1 + NEXT_PHRASES])

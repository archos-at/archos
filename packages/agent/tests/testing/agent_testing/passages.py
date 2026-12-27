from __future__ import annotations

import json
import re
from collections.abc import Iterator
from dataclasses import dataclass

import pytest

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block

_DOCUMENT_RE = re.compile(r'^document (?:(?P<id>[^\s"]+) )?(?P<title>"(?:[^"\\]|\\.)*")(?:, (?P<facts>.*))?$')
_HIT_RE = re.compile(r"^\[(?P<label>S?\d+)\] (?P<place>.*)$")
_LISTED_RE = re.compile(r'\[(S?\d+)\] ((?:"(?:[^"\\]|\\.)*"|(?!, \[S?\d+\] ).)*)')


@dataclass(frozen=True)
class Passage:
    label: str
    title: str
    document_id: str | None
    facts: str
    place: str
    body: str | None
    notes: tuple[str, ...] = ()


def passages(text: str) -> list[Passage]:
    return sorted(_read(text.split("\n")), key=lambda passage: int(passage.label.lstrip("S")))


def _read(lines: list[str]) -> Iterator[Passage]:
    document: re.Match[str] | None = None
    facts: list[str] = []
    for at, line in enumerate(lines):
        if found := _DOCUMENT_RE.match(line):
            document, facts = found, [found["facts"] or ""]
        elif document is None or line.startswith(">"):
            continue
        elif hit := _HIT_RE.match(line):
            quoted, notes = _text_below(lines[at + 1 :])
            yield _passage(document, facts, hit["label"], hit["place"], "\n".join(quoted) if quoted else None, notes)
        elif line.startswith(("also [", "at [")):
            for label, place in _LISTED_RE.findall(line):
                yield _passage(document, facts, label, place.strip(), None, ())
        elif not line:
            document = None
        elif not line.startswith("("):
            facts.append(line)


def _text_below(lines: list[str]) -> tuple[list[str], tuple[str, ...]]:
    quoted: list[str] = []
    notes: list[str] = []
    for line in lines:
        if line.startswith(">") and not notes:
            quoted.append(line[2:])
        elif line.startswith(("(", "[Licensed")):
            notes.append(line)
        else:
            break
    return quoted, tuple(notes)


def _passage(
    document: re.Match[str], facts: list[str], label: str, place: str, body: str | None, notes: tuple[str, ...]
) -> Passage:
    said = "\n".join(fact for fact in facts if fact)
    return Passage(label, json.loads(document["title"]), document["id"], said, place, body, notes)


def cited_keys(text: str) -> list[str]:
    block = get_grounding_block(text)
    return [hit.citation_key for hit in block.hits] if block is not None else []


@pytest.fixture
def grounding_capture() -> Iterator[None]:
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)

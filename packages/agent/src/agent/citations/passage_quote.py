from __future__ import annotations

import re
from collections.abc import Iterator

from agent.common.change_marks import without_markers
from agent.common.quoted_lines import one_line

QUOTE_CHARS = 300
MIN_QUOTE_CHARS = 20

_NUMBER_WEIGHT = 3

_WORD_RE = re.compile(r"(?P<number>\d+(?:[.,]\d+)*)|(?P<word>[^\W\d_]{4,})")
_STEM_CHARS = 6
_SENTENCE_END_RE = re.compile(r"(?<=[.!?;:])\s+(?=[^\W\d_a-zäöüß]|[(„\"–•-])")
_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s")
_ROW_RE = re.compile(r"^\s*\|")
_RULE_RE = re.compile(r"^[\s|:+-]*$")
_TORN_WORD_RE = re.compile(r"(?<=[^\W\d_])-\n(?=[a-zäöüß])")
_DECORATION_RE = re.compile(r"\*\*|__|^\s*>\s?|^\s*[*•-]\s+", re.MULTILINE)
_NOT_PRINTED_RE = re.compile(r"</?[a-z][^>]*>|⟦")


def words_behind(claim: str, passage: str) -> str | None:
    parts = list(_parts(without_markers(passage)))
    asked = _weights(claim)
    rated = [(sum(weight for word, weight in _weights(part).items() if word in asked), part) for part in parts]
    best = max(rated, key=lambda one: one[0], default=(0, ""))
    if best[0] > 0:
        return best[1]
    whole = " ".join(parts)
    return whole if len(parts) == 1 and len(whole) <= QUOTE_CHARS else None


def _weights(text: str) -> dict[str, int]:
    found: dict[str, int] = {}
    for match in _WORD_RE.finditer(text):
        if number := match.group("number"):
            found[number.replace(",", ".")] = _NUMBER_WEIGHT
        else:
            found[match.group("word").casefold()[:_STEM_CHARS]] = 1
    return found


def _parts(passage: str) -> Iterator[str]:
    for block in _blocks(passage):
        for sentence in _joined(_SENTENCE_END_RE.split(block)):
            yield from _within(sentence)


def _blocks(passage: str) -> Iterator[str]:
    prose: list[str] = []
    for line in [*_TORN_WORD_RE.sub("", passage).splitlines(), ""]:
        row = bool(_ROW_RE.match(line))
        if line.strip() and not row and not _HEADING_RE.match(line):
            prose.append(line)
            continue
        if prose:
            yield _printed("\n".join(prose))
            prose = []
        if row and not _RULE_RE.match(line):
            yield _printed(line).strip("| ")


def _printed(text: str) -> str:
    return "" if _NOT_PRINTED_RE.search(text) else one_line(_DECORATION_RE.sub("", text))


def _joined(sentences: list[str]) -> Iterator[str]:
    held = ""
    for sentence in sentences:
        held = f"{held} {sentence}".strip()
        if len(held) >= MIN_QUOTE_CHARS:
            yield held
            held = ""
    if held:
        yield held


def _within(sentence: str) -> Iterator[str]:
    while len(sentence) > QUOTE_CHARS:
        cut = sentence.rfind(" ", 0, QUOTE_CHARS + 1)
        cut = cut if cut > QUOTE_CHARS // 2 else QUOTE_CHARS
        yield sentence[:cut].rstrip()
        sentence = sentence[cut:].lstrip()
    if len(sentence) > 3:
        yield sentence

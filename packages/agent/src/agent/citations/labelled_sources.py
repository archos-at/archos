from __future__ import annotations

import re

from agent.citations.markdown_code import code_spans
from agent.citations.markdown_code import inside
from agent.citations.references import INLINE_CITATION_RE
from agent.citations.references import REFERENCE_HEADING_LINE_RE

_LABELLED_LINE_RE = re.compile(r"^(?P<lead>[^\S\n]*[-*][^\S\n]*)\[(?P<label>[^\[\]\n]+)\](?!\()[^\S\n]*(?P<rest>.*)$")
_ORIGIN_LABEL_RE = re.compile(r"^(?:KB|RIS|Web)$", re.IGNORECASE)
_NOT_A_LABEL_RE = re.compile(r"^(?:\d+|\^\d+|[ xX])$")


def number_labelled_sources(text: str) -> str:
    lines = text.split("\n")
    code = code_spans(text)
    heading = _heading_index(lines, code)
    if heading is None:
        return text
    numbers: dict[str, int] = {}
    next_number = max((int(n) for n in INLINE_CITATION_RE.findall(text)), default=0) + 1
    for index in range(heading + 1, len(lines)):
        match = _LABELLED_LINE_RE.match(lines[index])
        if match is None:
            continue
        label, rest = match.group("label").strip(), match.group("rest").strip()
        if _NOT_A_LABEL_RE.match(label):
            continue
        if _ORIGIN_LABEL_RE.match(label):
            if rest:
                lines[index] = f"{match.group('lead')}[{next_number}] [{label}] {rest}"
                next_number += 1
            continue
        if label not in numbers:
            numbers[label] = next_number
            next_number += 1
        reference = rest if label.casefold() in rest.casefold() else ", ".join(part for part in (label, rest) if part)
        lines[index] = f"{match.group('lead')}[{numbers[label]}] {reference}"
    if not numbers:
        return "\n".join(lines)
    body = "\n".join(lines[:heading])
    return _numbered_inline(body, numbers) + "\n" + "\n".join(lines[heading:])


def _heading_index(lines: list[str], code: list[tuple[int, int]]) -> int | None:
    found, offset = None, 0
    for index, line in enumerate(lines):
        if REFERENCE_HEADING_LINE_RE.match(line) and not inside(offset, code):
            found = index
        offset += len(line) + 1
    return found


def _numbered_inline(body: str, numbers: dict[str, int]) -> str:
    code = code_spans(body)
    pattern = re.compile(
        r"\[(" + "|".join(re.escape(label) for label in sorted(numbers, key=len, reverse=True)) + r")\](?!\()"
    )
    return pattern.sub(
        lambda match: match.group(0) if inside(match.start(), code) else f"[{numbers[match.group(1)]}]", body
    )

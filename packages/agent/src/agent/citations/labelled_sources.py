from __future__ import annotations

import re
from collections.abc import Iterator

from agent.citations.markdown_code import code_spans
from agent.citations.markdown_code import inside
from agent.citations.references import INLINE_CITATION_RE
from agent.citations.references import ORDERED_REFERENCE_LINE_RE
from agent.citations.references import REFERENCE_HEADING_LINE_RE
from agent.citations.report_layout import ORIGIN_TOKEN_RE
from agent.citations.report_layout import plain_spaces

_LABELLED_LINE_RE = re.compile(r"^(?P<lead>[^\S\n]*[-*][^\S\n]*)\[(?P<label>[^\[\]\n]+)\](?!\()[^\S\n]*(?P<rest>.*)$")
_NOT_A_LABEL_RE = re.compile(r"^(?:\d+|\^\d+|[ xX])$")
_INLINE_LABEL_RE = re.compile(r"\[([^\[\]\n]+)\](?!\()")
_UNLABELLED_LINE_RE = re.compile(r"^(?P<lead>[^\S\n]*[-*][^\S\n]+)(?P<rest>[^\[\s].*)$")


def number_labelled_sources(text: str) -> str:
    lines = text.split("\n")
    code = code_spans(text)
    heading = _heading_index(lines, code)
    if heading is None:
        return text
    numbers: dict[str, int] = {}
    ordered = [int(match.group(2)) for line in lines[heading + 1 :] if (match := ORDERED_REFERENCE_LINE_RE.match(line))]
    first = max([*(int(n) for n in INLINE_CITATION_RE.findall(text)), *ordered], default=0) + 1
    counter = iter(range(first, first + len(lines)))
    offset = sum(len(line) + 1 for line in lines[: heading + 1])
    for index in range(heading + 1, len(lines)):
        original = lines[index]
        if not inside(offset, code):
            lines[index] = _numbered_line(original, numbers, counter)
        offset += len(original) + 1
    _number_lines_cited_by_key(lines, heading, numbers, counter)
    if not numbers:
        return "\n".join(lines)
    body = "\n".join(lines[:heading])
    return _numbered_inline(body, numbers) + "\n" + "\n".join(lines[heading:])


def _numbered_line(line: str, numbers: dict[str, int], counter: Iterator[int]) -> str:
    match = _LABELLED_LINE_RE.match(line)
    if match is None:
        return line
    lead, label, rest = match.group("lead"), plain_spaces(match.group("label")).strip(), match.group("rest").strip()
    if _NOT_A_LABEL_RE.match(label):
        return line
    if ORIGIN_TOKEN_RE.match(f"[{label}]"):
        return f"{lead}[{next(counter)}] [{label}] {rest}" if rest else line
    number = next(counter)
    numbers.setdefault(label, number)
    reference = rest if label.casefold() in rest.casefold() else ", ".join(part for part in (label, rest) if part)
    return f"{lead}[{number}] {reference}"


def _number_lines_cited_by_key(lines: list[str], heading: int, numbers: dict[str, int], counter: Iterator[int]) -> None:
    body = "\n".join(lines[:heading])
    code = code_spans(body)
    for match in _INLINE_LABEL_RE.finditer(plain_spaces(body)):
        label = match.group(1).strip()
        if inside(match.start(), code) or label in numbers or not _may_be_a_key(label):
            continue
        index = _unnumbered_line_of(lines, heading, label.split(",")[0].casefold())
        if index is not None:
            numbers[label] = next(counter)
            lines[index] = _UNLABELLED_LINE_RE.sub(rf"\g<lead>[{numbers[label]}] \g<rest>", lines[index])


def _unnumbered_line_of(lines: list[str], heading: int, work: str) -> int | None:
    if len(work) < 4:
        return None
    for index in range(heading + 1, len(lines)):
        line = _UNLABELLED_LINE_RE.match(lines[index])
        if line and plain_spaces(line.group("rest")).casefold().startswith(work):
            return index
    return None


def _may_be_a_key(label: str) -> bool:
    return not _NOT_A_LABEL_RE.match(label) and not ORIGIN_TOKEN_RE.match(f"[{label}]")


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
    plain = plain_spaces(body)
    return "".join(_inline_pieces(body, plain, pattern, numbers, code))


def _inline_pieces(
    body: str, plain: str, pattern: re.Pattern[str], numbers: dict[str, int], code: list[tuple[int, int]]
) -> Iterator[str]:
    position = 0
    for match in pattern.finditer(plain):
        if inside(match.start(), code):
            continue
        yield body[position : match.start()]
        yield f"[{numbers[match.group(1)]}]"
        position = match.end()
    yield body[position:]

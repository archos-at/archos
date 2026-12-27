from __future__ import annotations

import re
from dataclasses import dataclass

from knowledge_layer.search import PASSAGE_MAX_CHARS

from agent.knowledge.law_lookup.locus import Grammar

SECTION_MAX_CHARS = 8000
WHOLE_SECTION_MAX_CHARS = 30_000

MAX_HEADINGS = 120
CONTENTS_MAX_HEADINGS = 300
NEAREST_HEADINGS = 8

_HEADING_MAX_CHARS = 120

__all__ = [
    "CONTENTS_MAX_HEADINGS",
    "MAX_HEADINGS",
    "PASSAGE_MAX_CHARS",
    "SECTION_MAX_CHARS",
    "WHOLE_SECTION_MAX_CHARS",
    "Section",
    "cut_on_subsection",
    "headings_index",
    "is_listing",
    "nearest_sections",
    "split_sections",
    "subsection_body",
    "subsection_numbers",
]


@dataclass(frozen=True)
class Section:
    kind: str
    number: str
    heading: str
    body: str
    opening: str = ""

    @property
    def label(self) -> str:
        return f"{self.kind} {self.number}" if self.kind and self.number else ""


def split_sections(text: str, grammar: Grammar) -> list[Section]:
    lines = text.splitlines()
    starts = [(index, match) for index, line in enumerate(lines) if (match := grammar.section_line.match(line))]
    sections = [
        Section(
            kind=grammar.units[grammar.unit_index(match)].sign,
            number=match.group("number"),
            heading=_heading_below(lines, index, match, grammar) or _heading_above(lines, index, grammar),
            body="\n".join(lines[index : _end_of(starts, position, len(lines))]).strip(),
            opening=_opening(lines, index, _end_of(starts, position, len(lines)), match, grammar),
        )
        for position, (index, match) in enumerate(starts)
        if not _front_matter(match)
    ]
    return _one_section_per_label([s for s in sections if _has_text(s, grammar)], grammar)


def _front_matter(marker: re.Match[str]) -> bool:
    return marker.group("number").lstrip("0") == ""


def _one_section_per_label(sections: list[Section], grammar: Grammar) -> list[Section]:
    kept: dict[str, Section] = {}
    for section in sections:
        best = kept.get(section.label)
        if section.label and (best is None or _provision_rank(section, grammar) > _provision_rank(best, grammar)):
            kept[section.label] = section
    return [section for section in sections if not section.label or kept[section.label] is section]


def _provision_rank(section: Section, grammar: Grammar) -> tuple[bool, int]:
    marker = grammar.section_line.match(section.body)
    return bool(marker and marker.group(0).rstrip().endswith(".")), len(section.body)


def _end_of(starts: list[tuple[int, object]], position: int, total: int) -> int:
    return starts[position + 1][0] if position + 1 < len(starts) else total


def _heading_above(lines: list[str], index: int, grammar: Grammar) -> str:
    previous = lines[index - 1].strip() if index > 0 else ""
    return previous if _is_heading(previous, grammar) else ""


def _heading_below(lines: list[str], index: int, marker: re.Match[str], grammar: Grammar) -> str:
    if lines[index][marker.end() :].strip():
        return ""
    below = lines[index + 1].strip() if index + 1 < len(lines) else ""
    return below if _is_heading(below, grammar) and not grammar.subsection_line.match(below) else ""


def _opening(lines: list[str], start: int, end: int, marker: re.Match[str], grammar: Grammar) -> str:
    own = lines[start : end - 1] if end < len(lines) and _heading_above(lines, end, grammar) else lines[start:end]
    text = " ".join(" ".join([own[0][marker.end() :], *own[1:]]).split())
    if len(text) <= _HEADING_MAX_CHARS:
        return text
    return text[:_HEADING_MAX_CHARS].rsplit(" ", 1)[0] + " …"


def _has_text(section: Section, grammar: Grammar) -> bool:
    return bool(grammar.section_line.sub("", section.body, count=1).strip())


def is_listing(sections: list[Section], grammar: Grammar) -> bool:
    labelled = [section for section in sections if section.label]
    return bool(labelled) and not any(_states_text(section, grammar) for section in labelled)


def _states_text(section: Section, grammar: Grammar) -> bool:
    marker, *rest = section.body.splitlines()
    lines = [line.strip() for line in (grammar.section_line.sub("", marker, count=1), *rest) if line.strip()]
    return any(
        line.startswith("(") or grammar.subsection_line.match(line) or not _is_heading(line, grammar) for line in lines
    )


def _is_heading(line: str, grammar: Grammar) -> bool:
    if not line or len(line) > _HEADING_MAX_CHARS:
        return False
    return not line.endswith((".", ":", ",", ";")) and not grammar.section_line.match(line)


def subsection_body(section: Section, subsection: str, grammar: Grammar) -> tuple[str, str]:
    if not subsection or not section.number:
        return section.body, ""
    marks = _subsection_marks(section.body, grammar)
    for position, (number, start) in enumerate(marks):
        if number.lower() != subsection.lower():
            continue
        end = marks[position + 1][1] if position + 1 < len(marks) else len(section.body)
        return section.body[start:end].strip(), number
    return section.body, ""


def subsection_numbers(body: str, grammar: Grammar) -> list[str]:
    return list(dict.fromkeys(number for number, _start in _subsection_marks(body, grammar)))


def _subsection_marks(body: str, grammar: Grammar) -> list[tuple[str, int]]:
    inline = grammar.subsection_inline.match(body)
    own = [(inline.group(1), 0)] if inline else []
    after = inline.end() if inline else 0
    return own + [(match.group(1), match.start()) for match in grammar.subsection_line.finditer(body, after)]


def cut_on_subsection(text: str, grammar: Grammar, limit: int = PASSAGE_MAX_CHARS) -> str:
    if len(text) <= limit:
        return text
    window = text[:limit]
    marks = [match.start() for match in grammar.subsection_line.finditer(window)]
    cut = marks[-1] if marks and marks[-1] > limit // 2 else window.rfind("\n")
    return text[: cut if cut > 0 else limit].rstrip() + "... [truncated]"


def headings_index(sections: list[Section], plural: str, limit: int = MAX_HEADINGS) -> str:
    shown = sections[:limit]
    lines = [_index_line(section) for section in shown]
    if len(sections) > len(shown):
        lines.append(f"… and {len(sections) - len(shown)} more {plural} (index truncated)")
    return "\n".join(lines)


def nearest_sections(
    sections: list[Section], asked: list[tuple[str, str]], count: int = NEAREST_HEADINGS
) -> list[Section]:
    near: set[int] = set()
    for kind, number in asked:
        own = [index for index, section in enumerate(sections) if section.kind.casefold() == kind.casefold()]
        own.sort(key=lambda index: abs(_leading_number(sections[index].number) - _leading_number(number)))
        near.update(own[:count])
    return [sections[index] for index in sorted(near)] or sections[:count]


def _leading_number(number: str) -> int:
    digits = re.match(r"\d+", number)
    return int(digits.group()) if digits else 0


def _index_line(section: Section) -> str:
    if section.heading:
        return f"{section.label} — {section.heading}"
    if section.opening:
        return f'{section.label} begins: "{section.opening}"'
    return section.label

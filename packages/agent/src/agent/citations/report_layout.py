from __future__ import annotations

import re
from collections.abc import Mapping
from functools import partial

from agent.citations.entries import LOCUS_MISMATCH_REASON
from agent.citations.entries import SourceEntry
from agent.citations.markdown_code import code_spans
from agent.citations.markdown_code import inside
from agent.citations.markdown_code import sub_outside_code
from agent.citations.references import CITATION_LINE_RE
from agent.citations.references import COLLAPSED_SOURCE_BOUNDARY_RE
from agent.citations.references import FOOTNOTE_INLINE_CITATION_RE
from agent.citations.references import FOOTNOTE_REFERENCE_LINE_RE
from agent.citations.references import GERMAN_REFERENCE_HEADING_LABEL_RE
from agent.citations.references import INLINE_CITATION_RE
from agent.citations.references import KL_CITATION_PATTERN_RE
from agent.citations.references import ORDERED_REFERENCE_LINE_RE
from agent.citations.references import REFERENCE_HEADING_LINE_RE
from agent.citations.references import SOURCE_LOCATION_CITATION_RE
from agent.citations.references import URL_IN_LINE_RE
from agent.citations.registry import SourceRegistry
from agent.citations.source_identity import source_origin_token

ORIGIN_TOKEN_RE = re.compile(r"^(\[(?:KB|RIS|Web)\])\s*", re.IGNORECASE)


def inject_origin_token(line: str, token: str) -> str:
    line_match = CITATION_LINE_RE.match(line)
    if line_match is None:
        return line
    ref_text = line_match.group(2)
    if ORIGIN_TOKEN_RE.match(ref_text):
        return line
    prefix = line[: line_match.start(2)]
    return f"{prefix}{token} {ref_text}"


def format_registry_reference(num: int, entry: SourceEntry) -> str | None:
    title = entry.title or entry.tool_name or entry.source_type or "Source"
    token = source_origin_token(entry)
    prefix = f"{token} " if token else ""
    if entry.url:
        return f"[{num}] {prefix}{title}: {entry.url}"
    if entry.citation_key:
        return f"[{num}] {prefix}{entry.citation_key}"
    return None


_LENTICULAR_BRACKET_RE = re.compile(r"[【】]")


def normalize_citation_syntax(report_text: str) -> str:
    report_text = sub_outside_code(
        _LENTICULAR_BRACKET_RE, lambda match: "[" if match.group(0) == "【" else "]", report_text
    )
    report_text = sub_outside_code(SOURCE_LOCATION_CITATION_RE, lambda match: f"[{match.group(1)}]", report_text)
    report_text = sub_outside_code(FOOTNOTE_REFERENCE_LINE_RE, lambda match: f"[{match.group(1)}] ", report_text)
    return sub_outside_code(FOOTNOTE_INLINE_CITATION_RE, lambda match: f"[{match.group(1)}]", report_text)


def _normalize_ordered_reference_lines(ref_section: str) -> str:
    return ORDERED_REFERENCE_LINE_RE.sub(r"\1[\2] \3", ref_section)


def _reference_segment_has_target(segment: str) -> bool:
    line_match = CITATION_LINE_RE.match(segment)
    if line_match is None:
        return False

    ref_text = line_match.group(2).strip()
    if URL_IN_LINE_RE.search(ref_text):
        return True

    cleaned = re.sub(r"\*+", "", ref_text).strip()
    return bool(KL_CITATION_PATTERN_RE.match(cleaned))


def _split_collapsed_source_line(line: str) -> str:
    first_line_match = CITATION_LINE_RE.match(line)
    if first_line_match is None:
        return line

    current_num = int(first_line_match.group(1))
    segment_start = 0
    segments: list[str] = []
    for boundary_match in COLLAPSED_SOURCE_BOUNDARY_RE.finditer(line):
        next_num = int(boundary_match.group(1))
        current_segment = line[segment_start : boundary_match.start()]
        if next_num <= current_num or next_num >= 1000 or not _reference_segment_has_target(current_segment):
            continue

        segments.append(current_segment.rstrip())
        segment_start = boundary_match.end()
        current_num = next_num

    if not segments:
        return line

    segments.append(line[segment_start:].lstrip())
    return "\n".join(segments)


_TYPESET_SPACE_RE = re.compile(r"[   -   　]")


def plain_spaces(text: str) -> str:
    return _TYPESET_SPACE_RE.sub(" ", text)


def normalize_source_section_layout(ref_section: str) -> str:
    ref_section = _normalize_ordered_reference_lines(_TYPESET_SPACE_RE.sub(" ", ref_section))
    lines = ref_section.split("\n")
    if lines and REFERENCE_HEADING_LINE_RE.match(lines[0]):
        lines[0] = "## Quellen" if GERMAN_REFERENCE_HEADING_LABEL_RE.search(lines[0]) else "## Sources"
        ref_section = "\n".join(lines)
    return "\n".join(_split_collapsed_source_line(line) for line in ref_section.split("\n"))


def inline_citation_numbers(text: str) -> set[int]:
    code = code_spans(text)
    return {int(match.group(1)) for match in INLINE_CITATION_RE.finditer(text) if not inside(match.start(), code)}


def drop_inline_citations_not_in(text: str, valid_numbers: set[int]) -> str:
    return sub_outside_code(
        _CITATION_WITH_SPACE_RE, lambda match: match.group(0) if int(match.group(1)) in valid_numbers else "", text
    )


def rewrite_inline_citations(text: str, numbers: Mapping[int, int]) -> str:
    return sub_outside_code(INLINE_CITATION_RE, partial(_rewritten, numbers), text)


def _rewritten(numbers: Mapping[int, int], match: re.Match[str]) -> str:
    number = numbers.get(int(match.group(1)))
    return match.group(0) if number is None else f"[{number}]"


_CITATION_WITH_SPACE_RE = re.compile(r"[ \t]*" + INLINE_CITATION_RE.pattern)


def drop_locus_mismatches(
    body: str, valid_citations: list[dict], registry: SourceRegistry
) -> tuple[str, list[dict], set[int]]:
    from agent.common.citation_locus import locus_mismatches

    entries = {
        citation["number"]: entry
        for citation in valid_citations
        if (entry := registry.entry_for_citation(citation)) is not None
    }
    code = code_spans(body)
    mismatches = [miss for miss in locus_mismatches(body, entries) if not inside(miss.start, code)]
    if not mismatches:
        return body, [], set()
    removed = [
        {"number": miss.number, "reason": LOCUS_MISMATCH_REASON, "locus": str(miss.locus), "line": ""}
        for miss in mismatches
    ]
    for miss in sorted(mismatches, key=lambda item: item.start, reverse=True):
        body = body[: miss.start].rstrip(" \t") + body[miss.end :]
    left = inline_citation_numbers(body)
    gone = {miss.number for miss in mismatches if miss.number not in left}
    return body, removed, gone


def renumber_citations(body: str, ref_section: str) -> tuple[str, str, dict[int, int]]:
    remaining = sorted(int(m.group(1)) for m in CITATION_LINE_RE.finditer(ref_section))
    renumber_map: dict[int, int] = {old: new for new, old in enumerate(remaining, 1)}

    if all(old == new for old, new in renumber_map.items()):
        return body, ref_section, renumber_map

    ref_section = INLINE_CITATION_RE.sub(partial(_rewritten, renumber_map), ref_section)
    return rewrite_inline_citations(body, renumber_map), ref_section, renumber_map

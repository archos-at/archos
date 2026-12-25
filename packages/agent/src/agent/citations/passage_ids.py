from __future__ import annotations

import re
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from html import unescape

from agent.citations.entries import SourceEntry
from agent.citations.entries import normalize_url
from agent.citations.markdown_code import code_spans
from agent.citations.markdown_code import inside
from agent.citations.references import INLINE_CITATION_RE
from agent.citations.references import MAX_CITATION_RANGE
from agent.citations.references import without_reference_sections
from agent.citations.registry import Passage
from agent.citations.registry import SourceRegistry
from agent.citations.report_layout import format_registry_reference
from agent.common.quoted_lines import passage_labels
from agent.common.url_safety import strip_signed_query

UNKNOWN_PASSAGE_REASON = "unknown_passage_id"
STRAY_NUMBER_REASON = "number_beside_passage_ids"

_ID = r"S\d{1,5}"
_RANGE = rf"{_ID}(?:[^\S\n]*[–-][^\S\n]*{_ID})?"
_PLACE = r"(?:Seiten?|S\.|pp?\.|pages?|Pkt\.?|Punkt|Abs\.?|Abschnitt|Kapitel|Tab\.?|Tabelle|§)"
_LOCATOR = rf"[^\S\n]*[,:]?[^\S\n]*{_PLACE}[^\[\]\n;]{{0,60}}"
_JOIN = r"[^\S\n]*(?:[,;&/]|und|and)[^\S\n]*"
PASSAGE_CITATION_RE = re.compile(rf"[^\S\n]*\[\^?({_RANGE}(?:{_JOIN}{_RANGE})*(?:{_LOCATOR})?)\](?!\()", re.IGNORECASE)
_RANGE_RE = re.compile(rf"({_ID})[^\S\n]*[–-][^\S\n]*({_ID})", re.IGNORECASE)
_ID_RE = re.compile(_ID, re.IGNORECASE)
_PLAUSIBLE_LABEL_RE = re.compile(r"\[(S\d{1,4})\]")
_STRAY_NUMBER_RE = re.compile(r"[^\S\n]*" + INLINE_CITATION_RE.pattern)
MIN_LANGUAGE_CONFIDENCE = 0.5
_WEB_RECORD_RE = re.compile(r'^<Document href="([^"\n]*)">$', re.MULTILINE)


def cites_passage_ids(text: str) -> bool:
    code = code_spans(text)
    return any(not inside(match.start(1), code) for match in PASSAGE_CITATION_RE.finditer(text))


def passage_ids_in(content: str) -> list[str]:
    return _PLAUSIBLE_LABEL_RE.findall(content)


def label_passages(content: str, labelled: Sequence[tuple[SourceEntry, str | None]]) -> str:
    ids = {number: passage_id for number, (_entry, passage_id) in enumerate(labelled, 1) if passage_id}
    if not ids:
        return content
    markers = [marker for marker in passage_labels(content) if marker.group(1).isdigit()]
    if sorted(int(marker.group(1)) for marker in markers) == list(range(1, len(labelled) + 1)):
        return _relabelled(content, markers, ids)
    by_url = {_url_key(entry.url): passage_id for entry, passage_id in labelled if entry.url and passage_id}
    records = [record for record in _WEB_RECORD_RE.finditer(content) if _url_key(record.group(1)) in by_url]
    if records and len(records) == len(by_url):
        for record in reversed(records):
            content = f"{content[: record.start()]}[{by_url[_url_key(record.group(1))]}]\n{content[record.start() :]}"
        return content
    lines = [f"[{passage_id}] {_label(entry)}" for entry, passage_id in labelled if passage_id]
    return content.rstrip("\n") + "\n\nCite by id: " + "; ".join(lines) + "\n"


def _relabelled(content: str, markers: Sequence[re.Match[str]], ids: Mapping[int, str]) -> str:
    for marker in reversed(markers):
        if passage_id := ids.get(int(marker.group(1))):
            content = content[: marker.start(1)] + passage_id + content[marker.end(1) :]
    return content


def _url_key(url: str | None) -> str:
    return normalize_url(strip_signed_query(unescape(url or "").strip())) if url else ""


def _label(entry: SourceEntry) -> str:
    return entry.citation_key or entry.url or entry.title or entry.tool_name or "result"


def cited_ids(cited: str) -> list[str]:
    def spelled_out(match: re.Match[str]) -> str:
        first, last = (int(match.group(part)[1:]) for part in (1, 2))
        if not first < last <= first + MAX_CITATION_RANGE:
            return match.group(0)
        return ",".join(f"S{number}" for number in range(first, last + 1))

    return [token.upper() for token in _ID_RE.findall(_RANGE_RE.sub(spelled_out, cited))]


def _replace_ids(match: re.Match[str], number_for: Callable[[str], int | None]) -> str:
    numbers = [n for token in cited_ids(match.group(1)) if (n := number_for(token)) is not None]
    whole = match.group(0)
    lead = whole[: len(whole) - len(whole.lstrip())]
    return lead + "".join(f"[{n}]" for n in dict.fromkeys(numbers)) if numbers else ""


def number_passage_ids(text: str, ids: Mapping[str, int]) -> str:
    return PASSAGE_CITATION_RE.sub(lambda match: _replace_ids(match, ids.get), text)


class StreamedIds:
    def __init__(self, registry: SourceRegistry) -> None:
        self._registry = registry
        self._numbers: dict[str, int] = {}

    def __call__(self, text: str) -> str:
        return PASSAGE_CITATION_RE.sub(lambda match: _replace_ids(match, self._number), text)

    def _number(self, token: str) -> int | None:
        passage = self._registry.passage(token)
        if passage is None:
            return None
        return self._numbers.setdefault(passage.id, len(self._numbers) + 1)


@dataclass(frozen=True)
class IdBinding:
    text: str
    bound: dict[int, str] = field(default_factory=dict)
    unknown: tuple[str, ...] = ()
    stray_numbers: tuple[int, ...] = ()

    def removed(self) -> list[dict]:
        return [
            *({"number": None, "line": token, "reason": UNKNOWN_PASSAGE_REASON} for token in self.unknown),
            *({"number": number, "line": "", "reason": STRAY_NUMBER_REASON} for number in self.stray_numbers),
        ]


def bind_passage_ids(text: str, registry: SourceRegistry, *, german: bool | None = None) -> IdBinding | None:
    if not cites_passage_ids(text):
        return None
    body = without_reference_sections(text, code_spans(text)).rstrip()
    code = code_spans(body)
    stray: list[int] = []

    def drop_number(match: re.Match[str]) -> str:
        if inside(match.start(), code):
            return match.group(0)
        stray.append(int(match.group(1)))
        return ""

    numbers: dict[str, int] = {}
    unknown: list[str] = []

    def number_for(token: str) -> int | None:
        passage = registry.passage(token)
        if passage is None:
            unknown.append(token)
            return None
        return numbers.setdefault(passage.id, len(numbers) + 1)

    def number(match: re.Match[str]) -> str:
        return match.group(0) if inside(match.start(1), code) else _replace_ids(match, number_for)

    body = _STRAY_NUMBER_RE.sub(drop_number, body)
    code = code_spans(body)
    body = PASSAGE_CITATION_RE.sub(number, body)
    bound = {n: passage_id for passage_id, n in numbers.items()}
    section = render_sources(bound, registry, german=reads_german(body) if german is None else german)
    return IdBinding(
        text=f"{body}\n\n{section}" if section else body,
        bound=bound,
        unknown=tuple(unknown),
        stray_numbers=tuple(dict.fromkeys(stray)),
    )


def render_sources(bound: dict[int, str], registry: SourceRegistry, *, german: bool) -> str:
    lines = [
        f"- {line}"
        for number, passage_id in sorted(bound.items())
        if (passage := registry.passage(passage_id)) is not None
        and (line := format_registry_reference(number, passage.entry))
    ]
    if not lines:
        return ""
    return ("## Quellen" if german else "## Sources") + "\n" + "\n".join(lines)


def bound_passages(bound: dict[int, str], registry: SourceRegistry) -> dict[int, Passage]:
    return {number: passage for number, passage_id in bound.items() if (passage := registry.passage(passage_id))}


def reads_german(text: str) -> bool:
    from agent.common.question_language import detect

    language = detect(PASSAGE_CITATION_RE.sub(" ", text))
    return language.code == "de" or language.confidence < MIN_LANGUAGE_CONFIDENCE

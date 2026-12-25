from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field

from agent.citations.citation_keys import entry_shelf
from agent.citations.citation_keys import parse_citation_key
from agent.citations.entries import SourceEntry
from agent.citations.markdown_code import code_spans
from agent.citations.markdown_code import inside
from agent.citations.passage_ids import PASSAGE_CITATION_RE
from agent.citations.passage_ids import cited_ids
from agent.citations.passage_ids import cites_passage_ids
from agent.citations.passage_quote import words_behind
from agent.citations.registry import SourceRegistry
from agent.citations.registry import bare_file_name
from agent.citations.roles import use_for_entry
from agent.common.clause_labels import heading_of
from agent.common.quoted_lines import one_line
from agent.common.source_kinds import Shelf
from agent.common.url_safety import strip_signed_query
from agent.common.web_sources import host_of

MAX_LABEL_CHARS = 300
MAX_CLAUSE_CHARS = 120

_NOT_QUOTED = frozenset({Shelf.PERSONAL, Shelf.SESSION})
_CITATION_RE = re.compile(
    r""":cite\[(?:\\.|\[(?:\\.|[^\[\]\\\n])*\]|[^\[\]\\\n])*\]\{(?:"[^"\n]*"|'[^'\n]*'|[^"'}\n])*\}"""
)
_FILE_NAME_RE = re.compile(
    r"\.(?:pdf|docx?|xlsx?|pptx?|md|txt|csv|ifc|dwg|dxf|png|jpe?g|tiff?|html?|eml|msg)$", re.IGNORECASE
)
_CLAUSE_NUMBER_RE = re.compile(r"\d+(?:\.\d+)*[a-z]?(?![\w.]*\d)")
_SAID_PAGE_RE = re.compile(r"(?:\bSeiten?|\bS\.|\bpp?\.|\bpages?)[^\S\n]*(\d{1,5})", re.IGNORECASE)
_SAID_CLAUSE_RE = re.compile(
    r"(?:\bPunkt|\bPkt\.?|\bKapitel|\bAbschnitt)[^\S\n]*(\d[\w.]*)|(§[^\S\n]*\d[^,;]*)", re.IGNORECASE
)
_IN_A_LABEL_RE = re.compile(r"[\\`*_\[\]<&$~|:]")
_IN_AN_ATTRIBUTE = {"&": "&amp;", '"': "&quot;", "`": "&#x60;", "|": "&#x7C;"}
_IN_AN_ATTRIBUTE_RE = re.compile(r'[&"`|]')
_SENTENCE_END_RE = re.compile(r"(?<=[.!?])\s+(?=[^\W\d_a-zäöüß])")
_HIDES_A_CITATION = (":", "\\")


@dataclass(frozen=True)
class CitedText:
    text: str
    quotes: frozenset[str] = frozenset()


@dataclass(frozen=True)
class Place:
    label: str
    document: str | None
    url: str | None
    page: int | None
    clause: str | None


@dataclass
class _Rewriting:
    registry: SourceRegistry
    german: bool
    without: frozenset[str]
    quotes: set[str] = field(default_factory=set)

    def source(self, passage_id: str, said: str, claim: str) -> str:
        passage = self.registry.passage(passage_id)
        if passage is None:
            return ""
        entry = passage.entry
        place = _place_of(entry, said, german=self.german)
        if place.document is None and not (place.url or "").startswith("https://"):
            return _named_only(place)
        return written_citation(place, self._quote(entry, claim))

    def _quote(self, entry: SourceEntry, claim: str) -> str | None:
        if entry_shelf(entry) in _NOT_QUOTED or (entry.citation_key or "") in self.registry.licensed_text:
            return None
        quote = words_behind(claim, entry.chunk_text or "")
        if quote is None or quote in self.without:
            return None
        self.quotes.add(quote)
        return quote


def with_page_citations(
    text: str, registry: SourceRegistry, *, german: bool, without: frozenset[str] = frozenset()
) -> CitedText:
    if not cites_passage_ids(text):
        return CitedText(text)
    kept = [*code_spans(text), *(match.span() for match in _CITATION_RE.finditer(text))]
    rewriting = _Rewriting(registry, german, without)

    def cite(match: re.Match[str]) -> str:
        if inside(match.start(1), kept):
            return match.group(0)
        claim = _claim_before(text, match.start())
        return _behind(
            text, match, [rewriting.source(token, match.group(1), claim) for token in cited_ids(match.group(1))]
        )

    return CitedText(PASSAGE_CITATION_RE.sub(cite, text), frozenset(rewriting.quotes))


def _behind(text: str, match: re.Match[str], sources: Sequence[str]) -> str:
    written = "".join(dict.fromkeys(source for source in sources if source))
    if not written:
        return ""
    whole = match.group(0)
    lead = whole[: len(whole) - len(whole.lstrip())]
    return f"{lead or ' '}{written}" if text[: match.start()].endswith(_HIDES_A_CITATION) else f"{lead}{written}"


def _claim_before(text: str, end: int) -> str:
    line = text[text.rfind("\n", 0, end) + 1 : end]
    said = PASSAGE_CITATION_RE.sub(" ", _CITATION_RE.sub(" ", line)).strip()
    return _SENTENCE_END_RE.split(said)[-1]


def _place_of(entry: SourceEntry, said: str, *, german: bool) -> Place:
    page = _page_of(entry, said)
    clause = _clause_of(entry, said)
    document = _document_of(entry)
    return Place(
        label=_label_of(entry, page, clause, german=german),
        document=document,
        url=None if document else _address_of(entry),
        page=page,
        clause=clause,
    )


def _document_of(entry: SourceEntry) -> str | None:
    if entry_shelf(entry) != Shelf.BASE:
        return entry.document_id
    file_name = bare_file_name(entry)
    return file_name if _FILE_NAME_RE.search(file_name) else None


def _address_of(entry: SourceEntry) -> str | None:
    use = use_for_entry(entry)
    address = entry.url or entry.public_url or (use.source_url if use else None)
    return strip_signed_query(address.strip()) if address else None


def _page_of(entry: SourceEntry, said: str) -> int | None:
    page = parse_citation_key(entry.citation_key)[1] if entry.citation_key else None
    named = _SAID_PAGE_RE.search(said)
    if page is None or named is None:
        return page
    return int(named.group(1)) if page <= int(named.group(1)) <= (entry.page_end or page) else page


def _clause_of(entry: SourceEntry, said: str) -> str | None:
    if entry.clause:
        heading = one_line(heading_of(entry.clause))
        number = _CLAUSE_NUMBER_RE.match(heading)
        return number.group(0) if number else heading[:MAX_CLAUSE_CHARS].rstrip() or None
    named = _SAID_CLAUSE_RE.search(said)
    return one_line(named.group(1) or named.group(2)).rstrip(".") if named else None


def _label_of(entry: SourceEntry, page: int | None, clause: str | None, *, german: bool) -> str:
    title = _FILE_NAME_RE.sub("", one_line(entry.title or bare_file_name(entry) or host_of(entry.url or "")))
    parts = [title]
    if clause and clause not in title:
        parts.append(f"{'Punkt' if german else 'clause'} {clause}" if clause[0].isdigit() else clause)
    if page is not None:
        parts.append(f"{'S.' if german else 'p.'} {page}")
    return ", ".join(part for part in parts if part)[:MAX_LABEL_CHARS]


def _escaped_label(label: str) -> str:
    return _IN_A_LABEL_RE.sub(lambda sign: f"\\{sign.group(0)}", label)


def _named_only(place: Place) -> str:
    label = _escaped_label(place.label)
    if not label:
        return ""
    return f"([{label}](<{place.url}>))" if place.url else f"({label})"


def written_citation(place: Place, quote: str | None) -> str:
    stated = {
        "document": place.document,
        "url": place.url,
        "page": str(place.page) if place.page else None,
        "clause": place.clause,
        "quote": quote,
    }
    attributes = " ".join(f'{name}="{_attribute(value)}"' for name, value in stated.items() if value)
    return f":cite[{_escaped_label(place.label or place.document or place.url or '')}]{{{attributes}}}"


def _attribute(value: str) -> str:
    return _IN_AN_ATTRIBUTE_RE.sub(lambda sign: _IN_AN_ATTRIBUTE[sign.group(0)], one_line(value))

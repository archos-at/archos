from __future__ import annotations

from dataclasses import dataclass

from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import Provision
from agent.knowledge.law_lookup.fetch import FetchedDocument
from agent.knowledge.law_lookup.sections import CONTENTS_MAX_HEADINGS
from agent.knowledge.law_lookup.sections import SECTION_MAX_CHARS
from agent.knowledge.law_lookup.sections import Section
from agent.knowledge.law_lookup.sections import headings_index
from agent.knowledge.law_lookup.sections import is_listing
from agent.knowledge.law_lookup.sections import nearest_sections
from agent.knowledge.law_lookup.sections import split_sections
from agent.knowledge.law_lookup.sections import subsection_body
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace

MAX_PASSAGES = 6
MAX_DOCUMENTS = 2


@dataclass(frozen=True)
class Selection:
    fetched: FetchedDocument
    picks: tuple[tuple[Section, str], ...]


def select_passages(address: Address, documents, trace: LookupTrace, law: LawSource, limit: int = MAX_DOCUMENTS):
    selections: list[Selection] = []
    budget = MAX_PASSAGES
    for fetched in documents[:limit]:
        sections = split_sections(fetched.document.text, law.grammar)
        if is_listing(sections, law.grammar):
            trace.listings[fetched.document.url] = _index_for(fetched, sections, law)
            continue
        picks = _pick(address, sections, fetched, law)
        if not picks and sections:
            trace.headings.append(_index_for(fetched, _index_of(address, sections), law))
        selections.append(Selection(fetched=fetched, picks=tuple(picks[:budget])))
        budget -= len(picks[:budget])
        if budget <= 0:
            break
    return [selection for selection in selections if selection.picks]


def _index_for(fetched: FetchedDocument, sections: list[Section], law: LawSource) -> str:
    title = fetched.document.title or fetched.candidate.title
    return f"{title}:\n{headings_index(sections, law.section_plural, CONTENTS_MAX_HEADINGS)}"


def _index_of(address: Address, sections: list[Section]) -> list[Section]:
    if not address.has_section:
        return sections
    return nearest_sections(sections, [(provision.kind, provision.number) for provision in address.provisions])


def _pick(address: Address, sections, fetched, law: LawSource) -> list[tuple[Section, str]]:
    if not sections:
        return _whole_document(fetched)
    if not address.has_section:
        return [(section, "") for section in sections] if fetched.candidate.one_provision else []
    picks: list[tuple[Section, str]] = []
    for section in sections:
        provision = address.for_section(section.kind, section.number)
        if provision is not None:
            picks.extend(_addressed(section, provision, law))
    return picks


def _addressed(section: Section, provision: Provision, law: LawSource) -> list[tuple[Section, str]]:
    if not provision.subsection or len(section.body) > SECTION_MAX_CHARS:
        return [(section, provision.subsection)]
    if not subsection_body(section, provision.subsection, law.grammar)[1]:
        return [(section, provision.subsection)]
    return [(section, provision.subsection), (section, "")]


def _whole_document(fetched: FetchedDocument) -> list[tuple[Section, str]]:
    document, candidate = fetched.document, fetched.candidate
    kind, _space, number = candidate.provision.partition(" ") if candidate.one_provision else ("", "", "")
    return [(Section(kind=kind, number=number, heading=document.title, body=document.text), "")]

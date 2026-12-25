from __future__ import annotations

from datetime import date

from agent.common.quoted_lines import named
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import Provision
from agent.knowledge.law_lookup.address import section_in
from agent.knowledge.law_lookup.candidates import Candidate
from agent.knowledge.law_lookup.extract import MAX_PASSAGES
from agent.knowledge.law_lookup.extract import Selection
from agent.knowledge.law_lookup.fetch import MAX_FETCHES
from agent.knowledge.law_lookup.named_law import replaced_note
from agent.knowledge.law_lookup.passages import IN_FORCE_TODAY
from agent.knowledge.law_lookup.passages import Passage
from agent.knowledge.law_lookup.passages import document_title
from agent.knowledge.law_lookup.sections import WHOLE_SECTION_MAX_CHARS
from agent.knowledge.law_lookup.sections import Section
from agent.knowledge.law_lookup.sections import subsection_numbers
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace


def _versions_of_sections(candidates: list[Candidate]) -> bool:
    fetchable = [candidate for candidate in candidates if candidate.fetchable]
    return bool(fetchable) and all(candidate.provision for candidate in fetchable)


def reads_for(candidates: list[Candidate], address: Address) -> int:
    if not _versions_of_sections(candidates):
        return MAX_FETCHES
    return max(MAX_FETCHES, len(address.provisions)) if address.sections else MAX_PASSAGES


def also_matched_line(address: Address, trace: LookupTrace, law: LawSource) -> list[str]:
    if address.has_section or not _versions_of_sections(trace.candidates):
        return []
    unread = [candidate for candidate in trace.candidates if not candidate.read_in(trace.fetched)]
    if not unread:
        return []
    named_in: dict[str, list[str]] = {}
    for candidate in unread:
        named_in.setdefault(candidate.title, []).append(candidate.provision)
    listed = "; ".join(f"{named(title)} {', '.join(provisions)}" for title, provisions in named_in.items())
    return [
        f"[{len(unread)} more matched in {law.wording.source} and were not read: {listed}. Ask for one by its law.]"
    ]


def in_force_lines(passages: list[Passage], day: date) -> list[str]:
    states = [passage.in_force for passage in passages]
    if states and all(state == IN_FORCE_TODAY for state in states):
        return [f"Every passage below is of the version {IN_FORCE_TODAY} ({day.isoformat()})."]
    return [
        f"[{index}] {passage.clause_label or 'the passage'}: this version is {passage.in_force} ({day.isoformat()})."
        for index, passage in enumerate(passages, 1)
        if passage.in_force
    ]


def unfound_lines(passages: list[Passage], address: Address, trace: LookupTrace, law: LawSource, day: str) -> list[str]:
    if not address.has_section:
        return []
    printed = {(passage.kind.casefold(), passage.number.casefold()) for passage in passages}
    return [
        f"[Not printed: {law.display_sign(provision.kind)} {provision.number}, because "
        f"{_reason(provision, passages, trace, law, day)}.]"
        for provision in address.provisions
        if (provision.kind.casefold(), provision.number.casefold()) not in printed
    ] + _missing_subsections(passages, address, law)


def _missing_subsections(passages: list[Passage], address: Address, law: LawSource) -> list[str]:
    lines = []
    for provision in address.provisions:
        own = [passage for passage in passages if _is_of(passage, provision)]
        if not provision.subsection or not own:
            continue
        subsection = f"{law.grammar.subsection_label} {provision.subsection}"
        if any(passage.clause_label.casefold().endswith(f" {subsection.casefold()}") for passage in own):
            continue
        section = f"{law.display_sign(provision.kind)} {provision.number}"
        numbered = any(subsection_numbers(passage.body, law.grammar) for passage in own)
        reason = (
            f"has no {subsection}" if numbered else f"shows no {law.grammar.subsection_label} numbers in the text read"
        )
        lines.append(
            f"[Not printed: {section} {subsection}, because {section} of {named(own[0].title)} {reason}. "
            f"All of {section} is printed instead.]"
        )
    return lines


def other_subsections_lines(selections: list[Selection], law: LawSource) -> list[str]:
    lines = []
    for selection in selections:
        title = document_title(selection.fetched.candidate, selection.fetched.document, law)
        sections = dict.fromkeys(section for section, _subsection in selection.picks)
        lines += [_other_subsections_line(section, selection, title, law) for section in sections]
    return [line for line in lines if line]


def _other_subsections_line(section: Section, selection: Selection, title: str, law: LawSource) -> str:
    printed = {subsection for each, subsection in selection.picks if each == section}
    others = [number for number in subsection_numbers(section.body, law.grammar) if number not in printed]
    if "" in printed or not others:
        return ""
    name = f"{law.display_sign(section.kind)} {section.number}"
    whole = f", or for {name} whole" if len(section.body) <= WHOLE_SECTION_MAX_CHARS else ""
    return (
        f"[{name} of {named(title)} also has {law.grammar.subsection_label} {', '.join(others)}, not printed: "
        f"ask for those you need in one call{whole}.]"
    )


def _is_of(passage: Passage, provision: Provision) -> bool:
    return (passage.kind.casefold(), passage.number.casefold()) == (
        provision.kind.casefold(),
        provision.number.casefold(),
    )


def _reason(provision: Provision, passages: list[Passage], trace: LookupTrace, law: LawSource, day: str) -> str:
    sign, source = law.display_sign(provision.kind), law.wording.source
    own = [candidate for candidate in trace.candidates if _holds(candidate, provision, law)]
    failed = [trace.failed[candidate.url] for candidate in own if candidate.url in trace.failed]
    if failed:
        return f"reading it from {source} failed ({failed[0]})"
    if own:
        return "it was found and not read in this call; ask for it in a call of its own"
    title = passages[0].title if passages else ""
    if _versions_of_sections(trace.candidates):
        return f"{source} lists no version of {sign} {provision.number} of {named(title)} in force {day}"
    return f"the text of {named(title)} that was read has no {sign} {provision.number}"


def _holds(candidate: Candidate, provision: Provision, law: LawSource) -> bool:
    if not candidate.provision:
        return False
    kind, number = section_in(candidate.provision, law.grammar)
    return number.casefold() == provision.number.casefold() and kind.casefold() in ("", provision.kind.casefold())


def swap_lines(passages: list[Passage], address: Address, law: LawSource) -> list[str]:
    if not (passages and address.law):
        return []
    note = replaced_note(address.law, passages[0].title, law)
    return [note] if note else []

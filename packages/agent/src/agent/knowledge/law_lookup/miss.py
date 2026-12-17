from __future__ import annotations

from public_sources.access.base import fold

from agent.common.quoted_lines import named
from agent.common.quoted_lines import quote
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import territory_sentence
from agent.knowledge.law_lookup.candidates import signals_case_law
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace


def miss_message(question: str, address: Address, trace: LookupTrace, law: LawSource, example: str = "") -> str:
    name = law.wording.source
    lines = [
        f"No {name} passage answered {question.strip()!r}.",
        f"Searched: {trace.searched or repr(question.strip())}"
        + (f" in {name} application {trace.collection}." if trace.collection else "."),
        territory_sentence(address, law),
    ]
    lines.extend(_as_of_lines(trace, law))
    lines.extend(_candidate_lines(trace))
    lines.extend(_headings_lines(trace, law))
    lines.append(_retry_line(question, address, trace, law, example))
    return "\n".join(lines)


def _as_of_lines(trace: LookupTrace, law: LawSource) -> list[str]:
    if not trace.as_of:
        return []
    if trace.fetched:
        return [
            f"Asked for the version in force on {trace.as_of}: {len(trace.fetched)} {law.wording.source} version "
            "document(s) of that day were read and none answered. Today's text is not given in their place."
        ]
    return [
        f"Asked for the version in force on {trace.as_of}: no {law.wording.source} version document of that day "
        f"was found ({trace.versions_dropped} hit(s) were versions of other days). Today's text is not given in "
        "its place; say the version of that day is not held, or call `knowledge-get` `view: edition-as-of` for the "
        "edition."
    ]


def _candidate_lines(trace: LookupTrace) -> list[str]:
    unread = [candidate for candidate in trace.candidates if not candidate.read_in(trace.fetched)]
    if not unread:
        return []
    return ["Matched but not read:"] + [
        f"  - {named(candidate.title or candidate.citation_url)}: "
        f"{candidate.unavailable or candidate.citation_url or candidate.url}{_failure(candidate, trace)}"
        for candidate in unread
    ]


def _failure(candidate, trace: LookupTrace) -> str:
    urls = (candidate.url, candidate.fallback.url if candidate.fallback is not None else "")
    reasons = [trace.failed[url] for url in urls if url in trace.failed]
    return f" (fetch failed: {'; '.join(reasons)})" if reasons else ""


def _headings_lines(trace: LookupTrace, law: LawSource) -> list[str]:
    if not trace.headings:
        return []
    return [
        "",
        f"The document was read; no {law.section_sign} in it answers the question. "
        "Its paragraphs (INDEX, not evidence):",
        *(quote(heading) for heading in trace.headings),
    ]


def _retry_line(question: str, address: Address, trace: LookupTrace, law: LawSource, example: str) -> str:
    wording = law.wording
    if not address.territory:
        return f"Retry once: name the {wording.subdivision}, e.g. jurisdiction='{wording.example_territory}'."
    case_law = law.lookup.case_law()[:3]
    statute = not trace.collection or trace.collection in law.lookup.consolidated()
    if case_law and statute and signals_case_law(question, law):
        others = "/".join(f"'{collection}'" for collection in case_law[1:])
        alternatives = f" (or {others})" if others else ""
        return f"Retry once with application='{case_law[0]}'{alternatives} if the answer is case law, not statute."
    if trace.headings:
        return f"Retry once with a different statutory term in the question, or name the {law.section_sign} directly."
    if address.law:
        return (
            f"Retry once: name the law of {address.territory} by its full title as {wording.source} states it "
            f"(the search for {address.law!r} read nothing)."
        )
    return _name_the_law(address, law, example)


def _name_the_law(address: Address, law: LawSource, example: str) -> str:
    wording = law.wording
    if not example and fold(wording.example_territory) == fold(address.territory):
        example = wording.example_work
    if example:
        return f"Retry once: name the law, e.g. instrument='{example}'."
    return f"Retry once: name the law of {address.territory} in instrument, by its title as {wording.source} states it."

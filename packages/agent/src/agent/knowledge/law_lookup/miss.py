from __future__ import annotations

from public_sources.access.base import fold

from agent.common.door_calls import LAW_LOOKUP
from agent.common.door_calls import door_call
from agent.common.quoted_lines import named
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import territory_sentence
from agent.knowledge.law_lookup.named_law import binding_laws
from agent.knowledge.law_lookup.named_law import binding_title
from agent.knowledge.law_lookup.named_law import closest_binding
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace


def contents_message(address: Address, trace: LookupTrace, law: LawSource) -> str:
    sign, plural = law.section_sign, law.section_plural
    return "\n".join(
        [
            f"No {sign} was asked for, so this is the table of contents (an index, not evidence).",
            territory_sentence(address, law),
            f"Its {plural}:",
            *trace.headings,
            f"Ask for the text with provisions, e.g. provisions=['{sign} 1'].",
        ]
    )


def _first_line(query: str, address: Address, trace: LookupTrace, law: LawSource) -> str:
    name = law.wording.source
    if trace.headings and address.has_section:
        asked = ", ".join(f"{law.display_sign(each.kind)} {each.number}" for each in address.provisions)
        when = f"on {trace.as_of}" if trace.as_of else "today"
        return f"{named(address.law or query)} has no {asked} in force {when}."
    return f"No {name} passage answered {query.strip()!r}." if query.strip() else f"No {name} passage was read."


def miss_message(
    query: str, address: Address, trace: LookupTrace, law: LawSource, example: str = "", words: str = ""
) -> str:
    name = law.wording.source
    lines = [
        _first_line(query, address, trace, law),
        f"Searched: {_searched(trace)}" + (f" in {name} application {trace.collection}." if trace.collection else "."),
        territory_sentence(address, law),
    ]
    lines.extend(_as_of_lines(trace, law))
    lines.extend(_candidate_lines(trace))
    if len(words.split()) > 1:
        lines.append(f"{name} matches a provision only when it holds every word of `query`: search for one word of it.")
    lines.extend(_headings_lines(trace, law))
    lines.append(_retry_line(address, trace, law, example))
    return "\n".join(lines)


def _searched(trace: LookupTrace) -> str:
    words = trace.searched or "(nothing)"
    if not trace.titles:
        return words
    titles = f"the law titled {' or '.join(repr(title) for title in dict.fromkeys(trace.titles))}"
    return titles if words.startswith("the ") else f"{titles}, then {words}"


def _as_of_lines(trace: LookupTrace, law: LawSource) -> list[str]:
    if not trace.as_of:
        return []
    if _undated_address(trace):
        return [f"Asked for the version in force on {trace.as_of}. Today's text is not given in its place."]
    if trace.fetched:
        return [
            f"Asked for the version in force on {trace.as_of}: {len(trace.fetched)} {law.wording.source} version "
            "document(s) of that day were read and none answered. Today's text is not given in their place."
        ]
    return [
        f"Asked for the version in force on {trace.as_of}: no {law.wording.source} version document of that day "
        f"was found ({trace.versions_dropped} hit(s) were versions of other days). Today's text is not given in "
        "its place; say the version of that day is not held."
    ]


def _undated_address(trace: LookupTrace) -> bool:
    return bool(trace.as_of) and any(each.origin == "address" and each.unavailable for each in trace.candidates)


def _candidate_lines(trace: LookupTrace) -> list[str]:
    unread = [candidate for candidate in trace.candidates if not candidate.read_in(trace.fetched)]
    if not unread:
        return []
    return ["Matched but not read:"] + [
        f"  - {candidate.title or candidate.citation_url or candidate.url}: "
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
        f"The document was read; no addressed {law.section_sign} was found. "
        f"Its nearest {law.section_plural} (INDEX, not evidence):",
        *trace.headings,
    ]


def _retry_line(address: Address, trace: LookupTrace, law: LawSource, example: str) -> str:
    wording = law.wording
    if _undated_address(trace):
        return f"Retry once with the name of the law, its {law.section_sign} and as_of='{trace.as_of}'."
    if not address.territory and law.lookup.territory is not None:
        return f"Retry once with jurisdiction='{wording.example_territory}' or the project's site."
    if trace.headings:
        return f"Retry once with a {law.section_sign} the law has, or without `provisions` for the table of contents."
    if example:
        return f"Retry once: name the law, e.g. instrument='{example}'."
    if not example and fold(wording.example_territory) == fold(address.territory):
        example = wording.example_work
        return f"Retry once: name the law, e.g. instrument='{example}'."
    if address.law:
        returned = _bound_call(address, law)
        if returned:
            return returned
        return (
            f"Retry once with the law's full title in instrument and the {law.section_sign} in provisions, "
            f"e.g. instrument='{address.law}', provisions=['{law.section_sign} 1']."
        )
    return (
        f"Retry once: name the law of {address.territory} in instrument, by its full title as {wording.source} "
        "states it."
    )


def _bound_call(address: Address, law: LawSource) -> str:
    close = closest_binding(address, law)
    if close is None:
        laws = binding_laws(address.territory)
        if len(laws) != 1:
            return ""
        close = laws[0]
    title = binding_title(close, law)
    provisions = [
        f"{law.display_sign(provision.kind)} {provision.number}"
        + (f" {law.grammar.subsection_label} {provision.subsection}" if provision.subsection else "")
        for provision in address.provisions
    ]
    call = door_call(
        LAW_LOOKUP,
        instrument=title,
        provisions=provisions or None,
        jurisdiction=address.territory or None,
    )
    return f"Retry once with the law the binding records name for {address.territory}: {call}"

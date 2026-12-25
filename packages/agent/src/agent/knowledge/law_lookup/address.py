from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from public_sources.access.base import fold
from public_sources.engines.base import ProvisionLink

from agent.knowledge.law_lookup.locus import Grammar
from agent.knowledge.law_lookup.source import LawSource

logger = logging.getLogger(__name__)

_ORDINAL_AHEAD = re.compile(r"\.\s*\w")

MAX_ADDRESSED_SECTIONS = 6

_DOCUMENT_NUMBER_RE = re.compile(r"^(?=[A-Za-z0-9_.\-]*\d{4})[A-Za-z]{2,4}[A-Za-z0-9_.\-]{4,}$")

TERRITORY_FROM_ARGUMENT = "jurisdiction argument"
TERRITORY_FROM_SITE = "the project's site"
TERRITORY_FROM_OFFICE = "the office's default place"

_MAX_RANGE_SPAN = 1000


class AddressRefusal(ValueError):
    pass


@dataclass(frozen=True)
class Provision:
    kind: str
    number: str
    subsection: str = ""


@dataclass(frozen=True)
class Address:
    kind: str = ""
    number: str = ""
    unread: tuple[Provision, ...] = ()
    subsection: str = ""
    law: str = ""
    url: str = ""
    document_number: str = ""
    territory: str = ""
    territory_source: str = ""
    link: ProvisionLink | None = None
    provisions: tuple[Provision, ...] = ()

    @property
    def national(self) -> bool:
        return not self.territory and self.territory_source == TERRITORY_FROM_ARGUMENT

    @property
    def has_section(self) -> bool:
        return bool(self.provisions or (self.kind and self.number))

    @property
    def sections(self) -> tuple[str, ...]:
        if self.provisions:
            return tuple(provision.number for provision in self.provisions)
        return (self.number,) if self.kind and self.number else ()

    def asked_of(self, kind: str, number: str) -> list[str]:
        section = (kind.casefold(), number.casefold())
        return [
            each.subsection for each in self.provisions if (each.kind.casefold(), each.number.casefold()) == section
        ]


def _first_section(text: str, grammar: Grammar) -> tuple[str, str, int]:
    for unit in grammar.units:
        match = grammar.first[unit.sign].search(text)
        if match:
            return unit.sign, match.group(1), match.start()
    return "", "", -1


def _list_from(text: str, kind: str, start: int, grammar: Grammar) -> tuple[tuple[str, ...], int]:
    first = grammar.signed[kind].match(text, start)
    if first is None:
        return (), start
    items, end = [first.group(1) + first.group(2).lower()], first.end()
    while True:
        qualified = False
        while qualifier := grammar.qualifier.match(text, end):
            qualified, end = True, qualifier.end()
        join = grammar.join.match(text, end)
        item = join and _next_item(text, kind, join, grammar, qualified=qualified)
        if not item:
            return tuple(dict.fromkeys(items)), end
        ranged = join.group(1).lower() in grammar.range_joins
        _extend(items, item.group(1), item.group(2).lower(), ranged=ranged)
        end = item.end()


def _next_item(text: str, kind: str, join: re.Match[str], grammar: Grammar, *, qualified: bool):
    signed = grammar.signed[kind].match(text, join.end())
    if signed or qualified:
        return signed
    bare = grammar.bare.match(text, join.end())
    if bare and join.group(1) == "," and _ORDINAL_AHEAD.match(text, bare.end()):
        return None
    return bare


def _extend(items: list[str], digits: str, tail: str, *, ranged: bool) -> None:
    if not ranged:
        items.append(digits + tail)
        return
    previous = re.match(r"(\d+)(.*)", items[-1])
    start, start_tail, end = int(previous.group(1)), previous.group(2), int(digits)
    if end == start and max(len(start_tail), len(tail)) > 1:
        items.append(digits + tail)
        return
    if end == start and tail > start_tail:
        first = chr(ord(start_tail) + 1) if start_tail else "a"
        items.extend(f"{end}{chr(code)}" for code in range(ord(first), ord(tail) + 1))
        return
    if end <= start:
        return
    last = min(end, start + _MAX_RANGE_SPAN)
    items.extend(str(value) for value in range(start + 1, last + 1))
    if tail and last == end:
        items.append(f"{end}{tail}")


def section_in(text: str, grammar: Grammar) -> tuple[str, str]:
    kind, number, _where = _first_section(text, grammar)
    return kind, number


def _parse_provision(raw: str, grammar: Grammar) -> tuple[list[Provision], str] | None:
    text = raw.strip()
    kind, number, where = _first_section(text, grammar)
    if not kind or where != 0:
        return None
    items, end = _list_from(text, kind, where, grammar)
    if not items or items[0] != number.lower() and items[0] != number:
        return None
    rest = text[end:].strip(" ,.;")
    cited = grammar.subsection_list.findall(text)
    subsection = grammar.subsection.fullmatch(cited[0]) if len(cited) == len(items) == 1 else None
    resolved_subsection = subsection.group(1) if subsection else ""
    law_name = _law_name(rest, "", "", grammar) if rest else ""
    return [Provision(kind, item, resolved_subsection) for item in items], law_name


def _entries(provisions: list[str] | tuple[str, ...], law_name: str, grammar: Grammar) -> tuple[list[str], str]:
    entries = list(provisions)
    if entries or not law_name:
        return entries, law_name
    _kind, _number, where = _first_section(law_name, grammar)
    if where < 0:
        return entries, law_name
    citation = _parse_provision(law_name[where:], grammar)
    if citation is None or not citation[0]:
        return entries, law_name
    if where == 0 and citation[1]:
        return [law_name[where:]], citation[1]
    return [law_name[where:]], _law_name(law_name, "", "", grammar)


def _collected(entries: list[str], grammar: Grammar, law: LawSource) -> tuple[list[Provision], list[Provision], str]:
    parsed: list[Provision] = []
    unread: list[Provision] = []
    trailing_law = ""
    for entry in entries:
        if not entry.strip():
            continue
        reading = _parse_provision(entry, grammar)
        if reading is None:
            forms = " or ".join(f"'{unit.forms[0]} 1'" for unit in law.lookup.locus.units)
            raise AddressRefusal(
                f"provision {entry!r} is not a provision with a sign and a number, such as {forms}. "
                "An annex is not read here."
            )
        found, trailing = reading
        trailing_law = trailing_law or trailing
        for provision in found:
            (parsed if len(parsed) < MAX_ADDRESSED_SECTIONS else unread).append(provision)
    return parsed, unread, trailing_law


def _is_document_number(text: str, law: LawSource) -> bool:
    try:
        return bool(_DOCUMENT_NUMBER_RE.match(text) and law.document_url(text))
    except Exception:  # noqa: BLE001 — a number the record cannot place is no address
        return False


def parse_address(
    instrument: str, provisions: list[str] | tuple[str, ...], jurisdiction: str, law: LawSource
) -> Address:
    grammar = law.grammar
    raw = (instrument or "").strip()
    public = law.public_host(raw) if raw else ""
    url = public if public and law.addressable(public) else ""
    number = public if not url and _is_document_number(public, law) else ""
    law_from_instrument = public if public and not url and not number else ""
    link = law.engine.provision_link(url) if url else None
    entries, law_from_instrument = _entries(provisions, law_from_instrument, grammar)
    parsed, unread, law_from_provision = _collected(entries, grammar, law)
    if link is not None and link.provision and not parsed:
        parsed.append(Provision(link.sign, link.provision, ""))
    law_name = law_from_instrument or law_from_provision
    if not law_name and parsed and not url and not number:
        raise AddressRefusal("`provisions` needs `instrument` naming the law, or a full citation including the law.")
    territory, territory_source = resolve_territory(jurisdiction, law)
    first = parsed[0] if parsed else Provision("", "", "")
    return Address(
        kind=first.kind,
        number=first.number,
        subsection=first.subsection,
        law=law_name,
        url=url,
        document_number=number,
        territory=territory,
        territory_source=territory_source,
        link=link,
        provisions=tuple(parsed),
        unread=tuple(unread),
    )


def _law_name(instrument: str, url: str, number: str, grammar: Grammar) -> str:
    if url or number:
        return ""
    rest = instrument
    for _ in range(8):
        kind, _number, where = _first_section(rest, grammar)
        if not kind:
            break
        _items, end = _list_from(rest, kind, where, grammar)
        rest = f"{rest[:where]} {rest[max(end, where + 1) :]}"
    rest = grammar.subsection_list.sub("", rest)
    rest = grammar.promulgation.sub("", rest)
    rest = grammar.trailing_reference.sub("", re.sub(r"\s{2,}", " ", rest).strip(" ,;-–"))
    return rest.strip(" ,.;-–")


def _valid_names(territory) -> list[str]:
    names = list(dict.fromkeys(territory.choices or territory.names.values()))
    return names


def resolve_territory(jurisdiction: str, law: LawSource) -> tuple[str, str]:
    territory = law.lookup.territory
    if not jurisdiction.strip():
        return _territory_from_context(law)
    wanted = fold(jurisdiction)
    if wanted == fold(law.source.territory):
        return "", TERRITORY_FROM_ARGUMENT
    if territory is None:
        raise AddressRefusal(
            f"{law.wording.source} carries no {law.wording.subdivision} records, so jurisdiction cannot be resolved."
        )
    matches: dict[str, str] = {}
    for territory_id, name in territory.names.items():
        if fold(territory_id) == wanted or fold(name) == wanted:
            matches[territory_id] = name
    by_name = {fold(name): territory_id for territory_id, name in territory.names.items()}
    for alias, choice in territory.aliases.items():
        if fold(alias) != wanted:
            continue
        territory_id = by_name.get(fold(choice)) or (choice if choice in territory.names else "")
        if territory_id:
            matches[territory_id] = territory.names.get(territory_id, choice)
    for choice in (item for item in territory.choices if fold(item) == wanted):
        territory_id = by_name.get(fold(choice))
        if territory_id:
            matches[territory_id] = choice
    if len(matches) == 1:
        name = next(iter(matches.values()))
        return name, TERRITORY_FROM_ARGUMENT
    names = _valid_names(territory)
    if len(matches) > 1:
        raise AddressRefusal(
            f"jurisdiction {jurisdiction!r} matches more than one {law.wording.subdivision}: "
            f"{', '.join(matches.values())}. Pass the full name or territory id."
        )
    raise AddressRefusal(
        f"jurisdiction {jurisdiction!r} is not a {law.wording.subdivision} in the binding data. "
        f"Valid: {', '.join(names)}, or {law.source.territory} for national law."
    )


def _territory_from_context(law: LawSource) -> tuple[str, str]:
    territory = law.lookup.territory
    if territory is None:
        return "", ""
    names = territory.names
    try:
        from agent.common.knowledge_context import turn_knowledge_context

        context = turn_knowledge_context()
    except Exception:  # noqa: BLE001 — no request context is the normal case off-request
        logger.debug("law_lookup: no site territory available", exc_info=True)
        return "", ""
    basis = TERRITORY_FROM_OFFICE if context.site_basis == "office" else TERRITORY_FROM_SITE
    nodes = (node for chain in context.chains.values() for node in chain)
    from_chain = next((names[node] for node in nodes if node in names), "")
    if from_chain:
        return from_chain, basis
    for place in context.site_places:
        wanted = fold(place)
        found = next(
            (name for territory_id, name in names.items() if fold(name) == wanted or fold(territory_id) == wanted),
            "",
        )
        if found:
            return found, basis
        alias = next(
            (
                choice
                for alias, choice in territory.aliases.items()
                if fold(alias) == wanted and choice in names.values()
            ),
            "",
        )
        if alias:
            return alias, basis
    return "", ""


def territory_sentence(address: Address, law: LawSource) -> str:
    word = law.wording.subdivision
    if address.national:
        return f"Read as national law of {law.source.territory}, with no {word} (from {address.territory_source})."
    if not address.territory:
        return (
            f"No {word} was resolved (pass `jurisdiction` or state the project's site), "
            f"so state law was not narrowed to one {law.wording.subdivision}."
        )
    return f"Assumed {word}: {address.territory} (from {address.territory_source})."

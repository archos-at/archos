from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from dataclasses import replace

from public_sources.access.base import fold
from public_sources.access.base import placeholders

from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import Provision
from agent.knowledge.law_lookup.address import section_in
from agent.knowledge.law_lookup.as_of import in_force_on
from agent.knowledge.law_lookup.as_of import not_ended_on
from agent.knowledge.law_lookup.as_of import parse_day
from agent.knowledge.law_lookup.as_of import today
from agent.knowledge.law_lookup.client import SourceRequestError
from agent.knowledge.law_lookup.named_law import runs_in
from agent.knowledge.law_lookup.named_law import searched_titles
from agent.knowledge.law_lookup.named_law import words_of as title_words
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace

logger = logging.getLogger(__name__)

MAX_CANDIDATES = 3
LIVE_PAGE_SIZE = 20
VERSIONS_PAGE_SIZE = 100


@dataclass(frozen=True)
class Candidate:
    title: str
    url: str = ""  # fetchable full text; empty for a reference-only entry
    citation_url: str = ""
    document_number: str = ""
    collection: str = ""
    territory: str = ""
    origin: str = ""  # "address" | "catalog" | "live"
    version_date: str = ""
    version_until: str = ""
    provision: str = ""  # the provision a version document holds, as the hit states it (``Engine.provision_field``)
    unavailable: str = ""  # why there is no full text, stated verbatim to the model
    whole_current: bool = False
    fallback: Candidate | None = None

    @property
    def fetchable(self) -> bool:
        return bool(self.url)

    @property
    def one_provision(self) -> bool:
        return bool(self.provision) and not self.whole_current

    def read_in(self, fetched: list[str]) -> bool:
        return self.url in fetched or (self.fallback is not None and self.fallback.url in fetched)


@dataclass(frozen=True)
class Search:
    law: LawSource
    client: object
    catalog_path: str = ""


async def collect_candidates(search: Search, address: Address, trace: LookupTrace, as_of: str = "", query: str = ""):
    if as_of:
        return await dated_candidates(search, address, trace, as_of, query)
    if address.link is not None and not (address.link.reference and address.link.provision):
        return await linked_candidates(search, address, trace)
    addressed = candidate_from_address(address, search.law)
    if addressed is not None:
        trace.searched = f"the address you passed ({addressed.citation_url})"
        return [addressed]
    matched = await matched_provisions(search, address, trace, query, today().isoformat())
    if matched:
        return matched
    listed = listed_candidates(address, search, query)
    if listed is not None:
        trace.searched = f"the documents {search.law.wording.source} lists, for {address.law or query!r}"
        return listed[:MAX_CANDIDATES]
    catalog = catalog_candidates(address, search) if not trace.collection else []
    entry = next((candidate for candidate in catalog if candidate.fetchable), None)
    if entry is not None:
        trace.searched = f"the curated norm catalog for {address.law or query!r}"
        dated = await addressed_versions(search, address, trace, today().isoformat(), entry)
        return dated or catalog[:MAX_CANDIDATES]
    sections = await addressed_versions(search, address, trace, today().isoformat())
    if sections:
        return sections
    named = await named_law_candidates(search, address, trace)
    if named:
        return named
    live = await live_candidates(search, address, trace, query)
    return sorted(catalog + live, key=lambda candidate: not candidate.fetchable)[:MAX_CANDIDATES]


def candidate_from_address(address: Address, law: LawSource) -> Candidate | None:
    if address.url:
        return Candidate(title="", url=address.url, citation_url=address.url, origin="address")
    if not address.document_number:
        return None
    url = law.document_url(address.document_number)
    return Candidate(title="", url=url, citation_url=url, document_number=address.document_number, origin="address")


async def linked_candidates(search: Search, address: Address, trace: LookupTrace) -> list[Candidate]:
    law, link = search.law, address.link
    trace.searched = f"the instrument the link {address.url} belongs to ({link.terms!r})"
    for collection, territory in _link_searches(law, address, trace.collection):
        plan = {"collection": collection, "terms": link.terms, "title": "", "territory": territory}
        args = _search_args(law, plan, "")
        first = address.provisions[0] if address.provisions else None
        if first is not None and _takes_provision(law):
            args.update(provision=first.number, provision_kind=first.kind)
        own = [hit for hit in await _hits(search, args) if _under(hit, link.instrument, law)]
        if own:
            trace.collection = collection
            return [candidate_from_hit(own[0], law)]
    if link.reference:
        return [Candidate(title="", url=address.url, citation_url=address.url, origin="address")]
    return [
        Candidate(
            title="",
            citation_url=address.url,
            origin="address",
            unavailable=(
                f"{law.wording.source} serves no document at this link without its document number, and a search "
                f"for {link.terms!r} found no instrument under {link.instrument}. Name the "
                f"{law.section_sign} and the law instead, e.g. instrument='{law.section_sign} 1 <law>'"
            ),
        )
    ]


def _link_searches(law: LawSource, address: Address, named: str) -> list[tuple[str, str]]:
    if named:
        return list(dict.fromkeys(((named, address.territory), (named, ""))))
    regional, national = law.lookup.statute(subdivision=True).id, law.lookup.statute(subdivision=False).id
    first = [(regional, address.territory)] if address.territory else []
    return list(dict.fromkeys((*first, (national, ""), (regional, ""))))


def _under(hit, instrument: str, law: LawSource) -> bool:
    own = law.engine.provision_link(law.public_host(hit.citation_url or hit.fetch_url))
    return own is not None and own.instrument == instrument


def listed_candidates(address: Address, search: Search, query: str) -> list[Candidate] | None:
    law = search.law
    documents = getattr(law.access.config, "documents", None)
    if law.lookup.search or not documents:
        return None
    wanted = fold(f"{address.law} {query}")
    named = [document for document in documents if document.title and fold(document.title) in wanted]
    chosen = named or (list(documents) if len(documents) == 1 else [])
    return [
        Candidate(title=document.title, url=document.url, citation_url=document.url, origin="record")
        for document in chosen
    ]


def catalog_candidates(address: Address, search: Search) -> list[Candidate]:
    from agent.common.norm_registry import focus_entries
    from agent.common.norm_registry import load_registry

    catalog = load_registry(search.catalog_path or None)
    if catalog is None or not address.law:
        return []
    found = named_entries(catalog.entries, address.law, search.law)
    matches = focus_entries(found, address.territory)
    return [candidate_from_entry(entry, search.law) for entry in matches[:MAX_CANDIDATES]]


def named_entries(entries, name: str, law: LawSource) -> list:
    wanted = title_words(name, law)
    scored = [(score, entry) for entry in entries if (score := _naming_score(entry, wanted, law))]
    return [entry for _score, entry in sorted(scored, key=lambda pair: -pair[0])]


def _naming_score(entry, wanted: tuple[str, ...], law: LawSource) -> int:
    names = (title_words(name, law) for name in (entry.title, entry.short, *entry.aliases) if name)
    return max((len(words) for words in names if words and runs_in(wanted, words)), default=0)


def territory_example(search: Search, territory: str, matched: list[str] | tuple[str, ...] = ()) -> str:
    from agent.common.norm_registry import load_registry

    catalog = load_registry(search.catalog_path or None) if territory else None
    if catalog is None:
        return ""
    own = [
        entry
        for entry in catalog.entries
        if entry.application and entry.document_number and fold(entry.federal_state) == fold(territory)
    ]
    matched_words = {title_words(title, search.law) for title in matched if title}
    successor = [entry for entry in own if title_words(entry.title, search.law) in matched_words]
    chosen = successor or own
    return chosen[0].title if chosen else ""


def candidate_from_entry(entry, law: LawSource) -> Candidate:
    in_source = bool(entry.application and entry.document_number)
    name = law.wording.source
    unavailable = ""
    if not in_source:
        unavailable = (
            f"Not in {name} - web source: {entry.source_url}"
            if entry.source_url
            else f"Not in {name} - no accessible full text (reference only, say so openly)"
        )
    return Candidate(
        title=entry.title,
        url=(entry.full_law_url or entry.citation_url) if in_source else "",
        citation_url=entry.citation_url or entry.source_url,
        document_number=entry.document_number,
        collection=entry.application,
        territory=entry.federal_state,
        origin="catalog",
        unavailable=unavailable,
        whole_current=in_source,
    )


def candidate_from_hit(hit, law: LawSource, *, whole_law: bool = True) -> Candidate:
    engine = law.engine
    own = Candidate(
        title=hit.title,
        url=hit.fetch_url,
        citation_url=hit.citation_url or hit.fetch_url,
        document_number=hit.document_number,
        collection=hit.application,
        territory=hit.metadata.get(engine.territory_field, "") if engine.territory_field else "",
        origin="live",
        version_date=hit.metadata.get(engine.in_force_from, "") if engine.in_force_from else "",
        version_until=hit.metadata.get(engine.in_force_until, "") if engine.in_force_until else "",
        provision=hit.metadata.get(engine.provision_field, "") if engine.provision_field else "",
    )
    if not (whole_law and hit.full_law_url):
        return own
    fallback = own if own.url and own.url != hit.full_law_url else None
    return replace(own, url=hit.full_law_url, version_date="", version_until="", whole_current=True, fallback=fallback)


def ranked_candidates(hits, law: LawSource) -> list[Candidate]:
    day = today()
    current = [hit for hit in hits if not_ended_on(hit.metadata, day, law.engine)]
    ended = [hit for hit in hits if not not_ended_on(hit.metadata, day, law.engine)]
    ranked = [candidate_from_hit(hit, law) for hit in current]
    read_today = {candidate.title for candidate in ranked}
    ranked += [_not_in_force(hit, law) for hit in ended if hit.title not in read_today]
    distinct: dict[str, Candidate] = {}
    for candidate in ranked:
        distinct.setdefault(candidate.url or candidate.title or candidate.citation_url, candidate)
    return list(distinct.values())[:MAX_CANDIDATES]


def _not_in_force(hit, law: LawSource) -> Candidate:
    engine = law.engine
    until = hit.metadata.get(engine.in_force_until, "") if engine.in_force_until else ""
    since = hit.metadata.get(engine.in_force_from, "") if engine.in_force_from else ""
    span = f"in force until {until}" if until else f"in force from {since}"
    return replace(
        candidate_from_hit(hit, law, whole_law=False),
        url="",
        unavailable=f"not in force today ({span}); the text of a past day is read with as_of",
    )


async def live_candidates(
    search: Search, address: Address, trace: LookupTrace, query: str = "", as_of: str = ""
) -> list[Candidate]:
    if not search.law.lookup.search or not (query.strip() or address.law):
        return []
    plan = search_plan(search, address, trace, query)
    hits = await _hits(search, _search_args(search.law, plan, as_of))
    if as_of:
        return versions_on(hits, as_of, trace, search.law)
    return ranked_candidates(hits, search.law)


async def dated_candidates(
    search: Search, address: Address, trace: LookupTrace, as_of: str, query: str = ""
) -> list[Candidate]:
    addressed = candidate_from_address(address, search.law)
    if addressed is not None:
        named = await _law_at(search, address, trace, addressed)
        if not named.title:
            return [named]
        address = replace(address, law=named.title, territory=named.territory or address.territory)
    kept = await addressed_versions(search, address, trace, as_of)
    kept = kept or await matched_provisions(search, address, trace, query, as_of)
    return kept or await live_candidates(search, address, trace, query, as_of)


async def _law_at(search: Search, address: Address, trace: LookupTrace, addressed: Candidate) -> Candidate:
    if address.link is not None:
        (found,) = await linked_candidates(search, address, trace)
        if found.title or not found.fetchable:
            return found
    source, sign = search.law.wording.source, search.law.section_sign
    number = address.sections[0] if address.sections else "1"
    return replace(
        addressed,
        url="",
        unavailable=(
            f"{source} finds the text of a past day by the name of the law, and this address names one document. Name "
            f"the {sign} and the law instead, e.g. instrument='{sign} {number} <law>'"
        ),
    )


async def matched_provisions(
    search: Search, address: Address, trace: LookupTrace, query: str, as_of: str
) -> list[Candidate]:
    law, day = search.law, parse_day(as_of)
    field = law.engine.provision_field
    if not query.strip() or address.provisions or not (law.lookup.search and field and day):
        return []
    if trace.collection and trace.collection not in law.lookup.consolidated():
        return []
    for collection, territory in _statute_searches(law, address, trace.collection):
        plan = {"collection": collection, "terms": query.strip(), "title": address.law, "territory": territory}
        hits = await _hits(search, _search_args(law, plan, as_of))
        held = [hit for hit in hits if hit.metadata.get(field) and in_force_on(hit.metadata, day, law.engine)]
        if held:
            trace.searched = f"{query.strip()!r} in the provisions of {law.wording.source}"
            trace.collection = collection
            matched = [candidate_from_hit(hit, law, whole_law=False) for hit in held]
            return sorted(matched, key=lambda candidate: not section_in(candidate.provision, law.grammar)[0])
    return []


async def named_law_candidates(search: Search, address: Address, trace: LookupTrace) -> list[Candidate]:
    law = search.law
    if not (address.law and law.lookup.search):
        return []
    if trace.collection and trace.collection not in law.lookup.consolidated():
        return []
    for title in searched_titles(address, law):
        trace.titles.append(title)
        found = await _law_titled(search, address, trace, title)
        if found:
            return found
    return []


async def _law_titled(search: Search, address: Address, trace: LookupTrace, title: str) -> list[Candidate]:
    law = search.law
    for collection, territory in _statute_searches(law, address, trace.collection):
        plan = {"collection": collection, "terms": "", "title": title, "territory": territory}
        args = _search_args(law, plan, today().isoformat(), page_size=VERSIONS_PAGE_SIZE)
        hits = _closest_titles(await _hits(search, args), title, law)
        if hits:
            trace.searched = f"the law titled {title!r}"
            trace.collection = collection
            return ranked_candidates(hits, law)
    return []


def _statute_searches(law: LawSource, address: Address, named: str) -> list[tuple[str, str]]:
    regional, national = law.lookup.statute(subdivision=True).id, law.lookup.statute(subdivision=False).id
    if named:
        return [(named, address.territory if named == regional else "")]
    if address.territory:
        return list(dict.fromkeys(((regional, address.territory), (national, ""))))
    return list(dict.fromkeys(((national, ""), (regional, ""))))


def _closest_titles(hits, name: str, law: LawSource) -> list:
    wanted = title_words(name, law)

    def distance(hit) -> int:
        words = title_words(hit.title, law)
        return 0 if words == wanted else 1 if runs_in(words, wanted) else 2

    return sorted(hits, key=distance)


async def addressed_versions(
    search: Search,
    address: Address,
    trace: LookupTrace,
    day: str,
    entry: Candidate | None = None,
) -> list[Candidate]:
    law = search.law
    if not (address.law and address.provisions and law.lookup.search):
        return []
    if entry is not None and entry.collection:
        searches = [(entry.collection, address.territory or entry.territory)]
    else:
        searches = _statute_searches(law, address, trace.collection)
    for title in [entry.title] if entry is not None else searched_titles(address, law):
        trace.titles.append(title)
        kept, found = await _versions_searched(search, address, trace, day, title, searches)
        if found:
            return kept
    return []


async def _versions_searched(
    search: Search, address: Address, trace: LookupTrace, day: str, title: str, searches: list[tuple[str, str]]
) -> tuple[list[Candidate], int]:
    found = 0
    for collection, territory in searches:
        plan = {"collection": collection, "terms": "", "title": title, "territory": territory}
        kept, seen = await _versions_titled(search, address, trace, day, plan)
        found += seen
        if kept:
            trace.searched = f"the versions of {title!r}"
            trace.collection = collection
            return kept, found
    return [], found


async def _versions_titled(search: Search, address: Address, trace: LookupTrace, day: str, plan: dict):
    narrows = _takes_provision(search.law)
    single = len(address.provisions) == 1
    kept, found = [], 0
    first = address.provisions[0] if address.provisions else None
    for provision in (first, None) if narrows and single else (None,):
        kept, count = await _versions(search, address, trace, day, plan, provision)
        found += count
        if kept:
            break
    if single or not narrows or not found:
        return kept, found
    held = {_provision_number(candidate, search.law) for candidate in kept}
    missing = [provision for provision in address.provisions if provision.number.lower() not in held]
    more = await asyncio.gather(*(_versions(search, address, trace, day, plan, provision) for provision in missing))
    added = [candidate for each, _count in more for candidate in each]
    return _in_asked_order([*kept, *added], address, search.law), found


async def _versions(
    search: Search, address: Address, trace: LookupTrace, day: str, plan: dict, provision: Provision | None
):
    args = _search_args(search.law, plan, day, page_size=VERSIONS_PAGE_SIZE)
    args.update(
        provision=provision.number if provision else "",
        provision_kind=provision.kind if provision else "",
    )
    hits = _of_the_named_law(await _hits(search, args), plan["title"], search.law)
    return versions_on(hits, day, trace, search.law, address), len(hits)


def _of_the_named_law(hits: list, title: str, law: LawSource) -> list:
    wanted = title_words(title, law)
    exact = [hit for hit in hits if title_words(hit.title, law) == wanted]
    return exact or hits


async def picked_versions(
    search: Search, picked: list[tuple[Candidate, str, str]], address: Address
) -> dict[tuple[str, str], str]:
    law = search.law
    if not (law.lookup.search and _takes_provision(law)):
        return {}
    named = {number.lower() for number in address.sections}
    asked = [each for each in picked if _undated(each[0]) and each[2].lower() not in named]
    found = await asyncio.gather(*(_version_since(search, *each) for each in asked))
    return {(candidate.url, number): since for (candidate, _kind, number), since in zip(asked, found) if since}


def _undated(candidate: Candidate) -> bool:
    return candidate.whole_current and not candidate.version_date and bool(candidate.title)


async def _version_since(search: Search, candidate: Candidate, kind: str, number: str) -> str:
    law, day = search.law, today()
    plan = {"collection": candidate.collection, "terms": "", "title": candidate.title, "territory": candidate.territory}
    args = _search_args(law, plan, day.isoformat(), page_size=VERSIONS_PAGE_SIZE)
    args.update(provision=number, provision_kind=kind)
    for hit in await _hits(search, args):
        stated = hit.metadata.get(law.engine.provision_field, "") if law.engine.provision_field else ""
        held = section_in(stated, law.grammar)[1].lower() == number.lower()
        if held and fold(hit.title) == fold(candidate.title) and in_force_on(hit.metadata, day, law.engine):
            return hit.metadata.get(law.engine.in_force_from, "") if law.engine.in_force_from else ""
    return ""


def _provision_number(candidate: Candidate, law: LawSource) -> str:
    return section_in(candidate.provision, law.grammar)[1].lower()


def _in_asked_order(candidates: list[Candidate], address: Address, law: LawSource) -> list[Candidate]:
    order = {number.lower(): index for index, number in enumerate(address.sections)}
    return sorted(candidates, key=lambda candidate: order.get(_provision_number(candidate, law), len(order)))


def _takes_provision(law: LawSource) -> bool:
    try:
        operation = law.access.operation(law.lookup.search)
    except Exception:  # noqa: BLE001 — an access type with no operations narrows nothing
        return False
    templates = [template for param in getattr(operation, "params", ()) for template in (param.name, param.value)]
    return any(name == "provision" for template in templates for name, _arg in placeholders(template))


async def _hits(search: Search, args: dict[str, str]) -> list:
    try:
        result = await search.client.search(args)
    except SourceRequestError as exc:
        logger.info("law_lookup: live search failed (%s)", exc)
        return []
    except Exception:
        logger.exception("law_lookup: live search failed")
        return []
    return list(result.hits)


def _search_args(law: LawSource, plan: dict, as_of: str, *, page_size: int = LIVE_PAGE_SIZE) -> dict[str, str]:
    args = {
        "application": plan["collection"],
        "query": plan["terms"],
        "title": plan["title"],
        "date_from": as_of,
        "date_to": "",
        "page": "1",
        "page_size": str(page_size),
    }
    if law.lookup.territory is not None:
        args[law.lookup.territory.argument] = plan["territory"]
    return args


def versions_on(hits, as_of: str, trace: LookupTrace, law: LawSource, address: Address | None = None):
    day = parse_day(as_of)
    kept = [hit for hit in hits if day is not None and in_force_on(hit.metadata, day, law.engine)]
    trace.versions_dropped = len(hits) - len(kept)
    if address is not None:
        kept = [hit for hit in kept if _holds_addressed(hit, address, law)]
    limit = max(MAX_CANDIDATES, len(address.sections)) if address is not None else MAX_CANDIDATES
    return [candidate_from_hit(hit, law, whole_law=False) for hit in kept[:limit]]


def _holds_addressed(hit, address: Address, law: LawSource) -> bool:
    field = law.engine.provision_field
    stated = hit.metadata.get(field, "") if field else ""
    if not stated or not address.provisions:
        return True
    kind, number = section_in(stated, law.grammar)
    return any(
        number.lower() == provision.number.lower() and kind.lower() in ("", provision.kind.lower())
        for provision in address.provisions
    )


def search_plan(search: Search, address: Address, trace: LookupTrace, query: str = "") -> dict:
    effective = {
        "collection": trace.collection or search.law.lookup.statute(subdivision=bool(address.territory)).id,
        "terms": query.strip(),
        "title": address.law,
        "territory": address.territory,
    }
    trace.searched = repr(effective["terms"] or effective["title"] or "")
    trace.collection = effective["collection"]
    return effective

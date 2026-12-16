from __future__ import annotations

import contextlib
import contextvars
import re
from collections.abc import Iterator
from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import field
from typing import TYPE_CHECKING
from typing import Any

if TYPE_CHECKING:
    from agent.project_context import RequestContext


@dataclass(frozen=True)
class GatePolicy:
    reads_law: bool
    may_bind: bool
    settled: bool


GATES: dict[str, GatePolicy] = {
    "organization_unplaced": GatePolicy(reads_law=False, may_bind=False, settled=False),
    "site_unknown": GatePolicy(reads_law=True, may_bind=False, settled=False),
    "not_entitled": GatePolicy(reads_law=False, may_bind=False, settled=False),
    "knowledge_unavailable": GatePolicy(reads_law=False, may_bind=False, settled=False),
    "none": GatePolicy(reads_law=True, may_bind=False, settled=False),
    "open": GatePolicy(reads_law=True, may_bind=True, settled=False),
    "core": GatePolicy(reads_law=True, may_bind=True, settled=True),
    "full": GatePolicy(reads_law=True, may_bind=True, settled=True),
}
GATE_STATES: tuple[str, ...] = tuple(GATES)

FAIL_CLOSED = GatePolicy(reads_law=False, may_bind=False, settled=False)


def gate_policy(state: str) -> GatePolicy:
    return GATES.get(state, FAIL_CLOSED)


MAX_LEAVES = 8
MAX_PACKS = 16
MAX_USES = 500

MAX_TEXT_CHARS = 16_000

EDITION_ROLES: tuple[str, ...] = ("binding", "guidance", "interpretation", "authority_practice", "information")

ROUTE_VIAS: tuple[str, ...] = ("territory", "relation", "none")

QUALIFIERS: tuple[str, ...] = ("uncurated", "office_maintained")


FRESHNESS: tuple[str, ...] = ("current", "check_due", "newer_known", "superseded")

TEXT_STATUSES: tuple[str, ...] = ("authentic", "official_non_prevailing", "translation")

USE_LABELS: tuple[str, ...] = ("uncurated_source", "check_overdue", "unchecked_since", "depends_on_connecting_factor")


@dataclass(frozen=True)
class UseRoute:
    work_id: str
    designation: str | None = None
    edition_label: str | None = None
    provision: str | None = None


@dataclass(frozen=True)
class SourceRef:
    scheme: str
    value: str


@dataclass(frozen=True)
class EditionUse:
    work_id: str
    edition_id: str | None
    role: str
    via: str
    qualifier: str | None = None
    corpus_files: tuple[str, ...] = ()
    designation: str | None = None
    edition_label: str | None = None
    issuer: str | None = None
    source_refs: tuple[SourceRef, ...] = ()
    scope_unsettled: bool = False
    date: str | None = None
    freshness: str | None = None
    last_checked_at: str | None = None
    labels: tuple[str, ...] = ()
    source_url: str | None = None
    route: UseRoute | None = None
    role_since: str | None = None
    language: str | None = None
    text_status: str | None = None


MAX_SOURCES = 8

MAX_EDITIONS = 200
MAX_BINDING_TERRITORIES = 32


@dataclass(frozen=True)
class EditionBindings:
    edition_id: str
    label: str
    binding_in: tuple[str, ...] = ()
    corpus_files: tuple[str, ...] = ()


@dataclass(frozen=True)
class LawSource:
    key: str
    revision_id: str
    country: str
    config: dict = field(default_factory=dict, compare=False, hash=False)


@dataclass(frozen=True)
class KnowledgeContext:
    gate: str
    reason: str | None = None
    coverage: str | None = None
    site_country: str | None = None
    site_assumed: bool = False
    chains: dict[str, tuple[str, ...]] = field(default_factory=dict)
    packs: dict[str, int] = field(default_factory=dict)
    retrieval_countries: frozenset[str] = frozenset()
    reference_dates: dict[str, dict[str, str]] = field(default_factory=dict)
    uses: tuple[EditionUse, ...] = ()
    text: str | None = None
    date: str | None = None
    updated_since_last_answer: tuple[str, ...] = ()
    undetermined: tuple[str, ...] = ()
    sources: tuple[LawSource, ...] = ()
    sources_dropped: tuple[str, ...] = ()
    editions: tuple[EditionBindings, ...] = ()

    @property
    def withholds_law(self) -> bool:
        return not gate_policy(self.gate).may_bind


UNAVAILABLE = KnowledgeContext(gate="knowledge_unavailable")


def _strings(value: object) -> tuple[str, ...]:
    return tuple(item for item in value if isinstance(item, str)) if isinstance(value, list) else ()


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


def _source_refs(raw: object) -> tuple[SourceRef, ...]:
    items = raw if isinstance(raw, list) else []
    return tuple(
        SourceRef(scheme=item["scheme"], value=item["value"].strip())
        for item in items
        if isinstance(item, dict) and _text(item.get("scheme")) and _text(item.get("value"))
    )


def _scope_unsettled(raw: object) -> bool:
    if raw is None:
        return False
    if not isinstance(raw, dict):
        return True
    return raw.get("verdict") != "applies" or bool(_strings(raw.get("open")))


_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


def _day(value: object) -> str | None:
    return value if isinstance(value, str) and _ISO_DAY.fullmatch(value) else None


def _route(raw: object) -> UseRoute | None:
    if not isinstance(raw, dict):
        return None
    work_id = _text(raw.get("workId"))
    if work_id is None:
        return None
    return UseRoute(
        work_id=work_id,
        designation=_text(raw.get("designation")),
        edition_label=_text(raw.get("editionLabel")),
        provision=_text(raw.get("provision")),
    )


def _language(value: object) -> str | None:
    text = _text(value)
    return text.strip() if text and len(text.strip()) <= 35 else None


def _public_url(value: object) -> str | None:
    text = _text(value)
    return text if text and text.startswith("https://") and len(text) <= 2000 else None


def _use(raw: object) -> EditionUse | None:
    if not isinstance(raw, dict):
        return None
    work_id, role, via = _text(raw.get("workId")), raw.get("role"), raw.get("via")
    if work_id is None or role not in EDITION_ROLES or via not in ROUTE_VIAS:
        return None
    qualifier = raw.get("qualifier")
    return EditionUse(
        work_id=work_id,
        edition_id=_text(raw.get("editionId")),
        role=str(role),
        via=str(via),
        qualifier=qualifier if qualifier in QUALIFIERS else None,
        corpus_files=_strings(raw.get("corpusFiles")),
        designation=_text(raw.get("designation")),
        edition_label=_text(raw.get("editionLabel")),
        issuer=_text(raw.get("issuer")),
        source_refs=_source_refs(raw.get("sourceRefs")),
        scope_unsettled=_scope_unsettled(raw.get("applicability")),
        date=_day(raw.get("date")),
        freshness=raw.get("freshness") if raw.get("freshness") in FRESHNESS else None,
        last_checked_at=_day(raw.get("lastCheckedAt")),
        labels=tuple(label for label in _strings(raw.get("labels")) if label in USE_LABELS),
        source_url=_public_url(raw.get("sourceUrl")),
        route=_route(raw.get("route")),
        role_since=_day(raw.get("roleSince")),
        language=_language(raw.get("language")),
        text_status=raw.get("textStatus") if raw.get("textStatus") in TEXT_STATUSES else None,
    )


def _reference_dates(procedures: object) -> dict[str, dict[str, str]]:
    result: dict[str, dict[str, str]] = {}
    for procedure in procedures if isinstance(procedures, list) else []:
        if not isinstance(procedure, dict) or not isinstance(procedure.get("id"), str):
            continue
        days = procedure.get("referenceDates")
        if not isinstance(days, dict):
            continue
        result[procedure["id"]] = {
            str(node): (day.get("date") or day.get("basis") or "undetermined")
            for node, day in days.items()
            if isinstance(day, dict)
        }
    return result


def _undetermined(value: object) -> tuple[str, ...]:
    entries = value if isinstance(value, list) else []
    return tuple(
        f"{entry['workId']}={entry['reason']}"
        for entry in entries[:MAX_USES]
        if isinstance(entry, dict) and isinstance(entry.get("workId"), str) and isinstance(entry.get("reason"), str)
    )


def _sources(value: object) -> tuple[LawSource, ...]:
    items = value if isinstance(value, list) else []
    return tuple(
        LawSource(key=item["key"], revision_id=item["revisionId"], country=item["country"], config=item["config"])
        for item in items[:MAX_SOURCES]
        if isinstance(item, dict)
        and all(_text(item.get(name)) for name in ("key", "revisionId", "country"))
        and isinstance(item.get("config"), dict)
    )


def parse_editions(value: object) -> tuple[EditionBindings, ...]:
    items = value if isinstance(value, list) else []
    return tuple(
        EditionBindings(
            edition_id=item["editionId"],
            label=item["label"].strip(),
            binding_in=_strings(item.get("bindingIn"))[:MAX_BINDING_TERRITORIES],
            corpus_files=_strings(item.get("corpusFiles")),
        )
        for item in items[:MAX_EDITIONS]
        if isinstance(item, dict) and _text(item.get("editionId")) and _text(item.get("label"))
    )


def parse_knowledge_context(raw: object) -> KnowledgeContext:
    if not isinstance(raw, dict):
        return UNAVAILABLE
    gate = raw.get("gate")
    if not isinstance(gate, dict) or gate.get("state") not in GATE_STATES:
        return UNAVAILABLE
    retrieval = raw.get("retrieval")
    countries = _strings(retrieval.get("countries")) if isinstance(retrieval, dict) else None
    if countries is None:
        return UNAVAILABLE
    leaves = [leaf for leaf in gate.get("leaves") or [] if isinstance(leaf, dict)][:MAX_LEAVES]
    coverage = leaves[0].get("coverage") if leaves and isinstance(leaves[0].get("coverage"), str) else None
    site_country = leaves[0].get("country") if leaves and isinstance(leaves[0].get("country"), str) else None
    site_assumed = bool(leaves) and leaves[0].get("certainty") == "unverified"
    chains_raw = raw.get("chains")
    chains = {str(leaf): _strings(chain) for leaf, chain in chains_raw.items()} if isinstance(chains_raw, dict) else {}
    packs = {
        pack["packId"]: pack["seq"]
        for pack in (raw.get("packs") or [])[:MAX_PACKS]
        if isinstance(pack, dict) and isinstance(pack.get("packId"), str) and isinstance(pack.get("seq"), int)
    }
    raw_uses = raw.get("uses")
    uses = tuple(use for use in map(_use, raw_uses[:MAX_USES] if isinstance(raw_uses, list) else []) if use)
    text = _text(raw.get("text"))
    return KnowledgeContext(
        gate=str(gate["state"]),
        reason=gate.get("reason") if isinstance(gate.get("reason"), str) else None,
        coverage=coverage,
        site_country=site_country,
        site_assumed=site_assumed,
        chains=chains,
        packs=packs,
        retrieval_countries=frozenset(countries),
        reference_dates=_reference_dates(raw.get("procedures")),
        uses=uses,
        text=text[:MAX_TEXT_CHARS] if text else None,
        date=raw.get("date") if isinstance(raw.get("date"), str) else None,
        updated_since_last_answer=_strings(raw.get("updatedSinceLastAnswer"))[:MAX_PACKS],
        undetermined=_undetermined(raw.get("undetermined")),
        sources=_sources(raw.get("sources")),
        sources_dropped=_strings(raw.get("sourcesDropped"))[:MAX_SOURCES],
        editions=parse_editions(raw.get("editions")),
    )


def trace_metadata(context: KnowledgeContext) -> dict[str, object]:
    return {
        "gate": context.gate,
        "coverage": context.coverage or "none",
        "jurisdiction_chains": ";".join(f"{leaf}:{'>'.join(chain)}" for leaf, chain in sorted(context.chains.items())),
        "pack_seqs": ",".join(f"{pack}:{seq}" for pack, seq in sorted(context.packs.items())),
        "reference_dates": ";".join(
            f"{procedure}@{node}={day}"
            for procedure, days in sorted(context.reference_dates.items())
            for node, day in sorted(days.items())
        ),
        "base_updated_since_last_answer": ",".join(context.updated_since_last_answer),
        "building_law_uses": len(context.uses),
        "undetermined_editions": ";".join(context.undetermined),
        "law_sources": ",".join(f"{source.key}@{source.revision_id}" for source in context.sources),
        "law_sources_dropped": ",".join(context.sources_dropped),
    }


def use_for_source_ref(context: KnowledgeContext, scheme: str, value: str) -> EditionUse | None:
    wanted = (scheme, value.strip())
    named = [use for use in context.uses if any((ref.scheme, ref.value) == wanted for ref in use.source_refs)]
    return next((use for use in named if use.edition_id is None), named[0] if named else None)


_turn_knowledge_context: contextvars.ContextVar[KnowledgeContext | None] = contextvars.ContextVar(
    "_turn_knowledge_context", default=None
)


def set_turn_knowledge_context(value: KnowledgeContext | None) -> None:
    _turn_knowledge_context.set(value)


def get_turn_knowledge_context() -> KnowledgeContext | None:
    return _turn_knowledge_context.get()


def turn_knowledge_context() -> KnowledgeContext:
    return _turn_knowledge_context.get() or UNAVAILABLE


class _Unscoped:
    def __repr__(self) -> str:
        return "UNSCOPED"

    def __bool__(self) -> bool:
        return False


UNSCOPED = _Unscoped()

_unscoped_reads: contextvars.ContextVar[bool] = contextvars.ContextVar("_unscoped_reads", default=False)


@contextlib.contextmanager
def unscoped_corpus_reads() -> Iterator[None]:
    token = _unscoped_reads.set(True)
    try:
        yield
    finally:
        _unscoped_reads.reset(token)


def corpus_countries() -> frozenset[str] | _Unscoped:
    context = _turn_knowledge_context.get()
    if context is not None:
        return context.retrieval_countries
    if _unscoped_reads.get():
        return UNSCOPED
    from agent.knowledge.scoping import bound_scope_entries

    bound = bound_scope_entries()
    if bound is not None:
        return _base_countries(bound)
    from agent.project_context import RequestContext

    try:
        request = RequestContext.from_context()
    except Exception:  # noqa: BLE001 - a context that cannot be read is a request we cannot vouch for
        return frozenset()
    if _belongs_to_no_request(request):
        return UNSCOPED
    return _base_countries(request.collection_scope_entries or [])


def _base_countries(entries: Any) -> frozenset[str]:
    for entry in entries:
        if isinstance(entry, Mapping) and entry.get("shelf") == "base" and isinstance(entry.get("countries"), list):
            return frozenset(country for country in entry["countries"] if isinstance(country, str))
    return frozenset()


def _belongs_to_no_request(request: RequestContext) -> bool:
    return (
        request.collection_scope_entries is None
        and request.organization_id is None
        and request.user_id is None
        and request.envelope_header is None
    )


def binding_editions() -> frozenset[str]:
    context = _turn_knowledge_context.get()
    if context is None:
        return frozenset()
    return frozenset(use.edition_id for use in context.uses if use.role == "binding" and use.edition_id)


NOT_NAMED_AT_SITE = (
    "not an edition the law at this project's site names; check which edition binds there before citing it "
    "as a requirement"
)


_door_editions: contextvars.ContextVar[tuple[EditionBindings, ...]] = contextvars.ContextVar(
    "_door_editions", default=()
)


@contextlib.contextmanager
def door_editions(editions: tuple[EditionBindings, ...]) -> Iterator[None]:
    token = _door_editions.set(editions)
    try:
        yield
    finally:
        _door_editions.reset(token)


def _editions_in_reach() -> tuple[EditionBindings, ...]:
    context = _turn_knowledge_context.get()
    return context.editions if context is not None and context.editions else _door_editions.get()


def edition_bindings_note(edition_id: str | None, file_name: str | None) -> str | None:
    editions = _editions_in_reach()
    if edition_id:
        edition = next((item for item in editions if item.edition_id == edition_id), None)
    else:
        name = (file_name or "").rsplit("/", 1)[-1].lower()
        edition = next((item for item in editions if name and name in (f.lower() for f in item.corpus_files)), None)
    if edition is None:
        return None
    where = ", ".join(edition.binding_in) if edition.binding_in else "keinem Land"
    return f"{edition.label}; verbindlich in: {where}"


def edition_note(edition_id: str | None, file_name: str | None, *, base: bool) -> str | None:
    bindings = edition_bindings_note(edition_id, file_name if base else None)
    site = _site_edition_note(edition_id, file_name, base=base)
    return "; ".join(note for note in (bindings, site) if note) or None


def _site_edition_note(edition_id: str | None, file_name: str | None, *, base: bool) -> str | None:
    context = _turn_knowledge_context.get()
    if context is None or not context.uses or not gate_policy(context.gate).may_bind:
        return None
    use = _use_of_hit(context.uses, edition_id, file_name if base else None)
    if use is None:
        return NOT_NAMED_AT_SITE if edition_id and gate_policy(context.gate).settled else None
    label = use.edition_label or use.designation or "this edition"
    through = f" through {use.route.designation}" if use.route is not None and use.route.designation else ""
    since = f" since {use.role_since}" if use.role_since else ""
    uncurated = ", from a source not yet reviewed" if use.qualifier == "uncurated" else ""
    role = "binding" if use.role == "binding" else use.role.replace("_", " ")
    return f"{label}: {role} at this project's site{through}{since}{uncurated}"


def _use_of_hit(uses: tuple[EditionUse, ...], edition_id: str | None, file_name: str | None) -> EditionUse | None:
    if edition_id:
        return next((use for use in uses if use.edition_id == edition_id), None)
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    if not name:
        return None
    return next((use for use in uses if name in (corpus.lower() for corpus in use.corpus_files)), None)


def base_corpus_readable() -> bool | None:
    countries = corpus_countries()
    return None if countries is UNSCOPED else bool(countries)


def law_tools_allowed(country: str) -> bool:
    context = turn_knowledge_context()
    return gate_policy(context.gate).reads_law and country.upper() in context.retrieval_countries


def corpus_country_allowed(country: str) -> bool:
    return country.upper() in turn_knowledge_context().retrieval_countries


_GATE_NOTES: dict[str, str] = {
    "organization_unplaced": (
        "## Building law: the office's country is not set\n\n"
        "No country's building law is read for this turn: the legal corpus and the legal-database tools are "
        "withheld. Answer from the project's documents and general planning knowledge, present no rule as "
        "binding, and say once that an administrator sets the office's country in the settings."
    ),
    "site_unknown": (
        "## Building law: site not stated\n\n"
        "Nothing places this project's site, so no country's building law is known to apply. Present no value as "
        "this project's requirement, derive no building class, name no edition as binding, and do not assume a "
        "country: a place the project memory, a note or a document mentions is not a confirmed site and settles "
        "nothing. {covered} When the answer turns on the jurisdiction, say that the site is missing and ask "
        "for the country and Land. A question for a limit, a distance, a class or another requirement turns on it: "
        "the answer asks for the site and names no figure from any law or guideline, not even as an orientation "
        "or an example, because the site decides which figure applies."
    ),
    "not_entitled": (
        "## Building law: {country}, not included\n\n"
        "The site is in {country}, whose building law this office's workspace does not include. Present no rule "
        "as binding for it, derive no building class, and do not cite another country's law as a requirement "
        "here. Say so once; the project's documents and general planning knowledge still answer."
    ),
    "knowledge_unavailable": (
        "## Building law: not available this turn\n\n"
        "The building-law base could not be read for this turn. Present no rule as binding and derive no "
        "building class; say once that the building law could not be read just now and the person may ask again."
    ),
    "none": (
        "## Building law: {country}, no base yet\n\n"
        "{country}'s base knowledge is not published yet. You may read and quote its primary law, but present "
        "no edition as binding at this site and derive no building class; say once that which edition binds "
        "cannot be determined until the base is published."
    ),
    "open": (
        "## Building law: {country}, open coverage\n\n"
        "The base for {country} holds its works and editions, not yet reviewed in depth. Cite what it holds, and "
        "say once that the coverage is open, so the person checks the source before relying on it."
    ),
}

WEB_IS_INFORMATION = (
    "A web page is never the source of a requirement or of which edition binds: what the web says about a "
    "law is unverified information, labelled as such, and a norm the knowledge base holds is cited from the "
    "knowledge base, never from a web copy."
)


def covered_sentences(countries: frozenset[str]) -> str:
    if not countries:
        return (
            "This office's base covers no country, so no country's primary law is read here: a place the "
            "question names is not covered, so say so plainly."
        )
    covered = ", ".join(sorted(countries))
    return (
        f"You may read and quote the primary law of {covered} as information. A place the question names "
        f"outside {covered} is not covered by this office's base: say so plainly."
    )


ASSUMED_SITE_NOTE = (
    "The site this law is read for is an assumption in the project memory, not a confirmed fact. Do not "
    "mention that as a routine caveat. Only where the answer would be different in another Land or country, "
    "say once which site the answer assumes and ask the person to confirm it."
)


def gate_note(context: KnowledgeContext) -> str | None:
    note = _GATE_NOTES.get(context.gate)
    covered = covered_sentences(context.retrieval_countries)
    lines = [note.format(country=context.site_country or "the site's country", covered=covered)] if note else []
    if note:
        lines.append(WEB_IS_INFORMATION)
    if context.site_assumed and gate_policy(context.gate).may_bind:
        lines.append(ASSUMED_SITE_NOTE)
    return "\n\n".join(lines) or None


def base_update_note(context: KnowledgeContext) -> str | None:
    if not context.updated_since_last_answer:
        return None
    return (
        "The building-law base was updated since this conversation's last answer "
        f"({', '.join(context.updated_since_last_answer)}). Where this answer differs from an earlier one, say so."
    )

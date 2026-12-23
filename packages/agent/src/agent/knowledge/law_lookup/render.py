from __future__ import annotations

from collections.abc import Sequence
from types import SimpleNamespace

from knowledge_layer.search import trace_lanes_for_chunks as _trace_lanes_for_chunks
from knowledge_layer.search import trace_lanes_for_hits

from agent.common.door_calls import LAW_LOOKUP
from agent.common.door_calls import door_call
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import SourceRevision
from agent.common.grounding_block import render_grounding_block
from agent.common.passage_print import TRUNCATION_MARKER
from agent.common.quoted_lines import quote
from agent.common.source_kinds import Shelf
from agent.common.source_records import InForceSaid
from agent.common.wire_steps import TraceLane
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.address import territory_sentence
from agent.knowledge.law_lookup.as_of import parse_day
from agent.knowledge.law_lookup.as_of import today
from agent.knowledge.law_lookup.edition_in_force import BindingLaw
from agent.knowledge.law_lookup.edition_in_force import EditionAnswer
from agent.knowledge.law_lookup.passages import DOC_CLASS
from agent.knowledge.law_lookup.passages import IN_FORCE_TODAY
from agent.knowledge.law_lookup.passages import SCORE_ADDRESSED
from agent.knowledge.law_lookup.passages import Passage
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.trace import LookupTrace


def format_passages(
    passages: list[Passage],
    address: Address,
    law: LawSource,
    tool: str,
    notes: Sequence[str] = (),
    facts: Sequence[str] = (),
    trace: LookupTrace | None = None,
) -> str:
    asked = trace or LookupTrace()
    return render_grounding_block(
        GroundingBlock(
            preamble="\n".join([*notes, *_preamble_lines(passages, address, law), *facts]),
            degraded_banner="",
            hits=tuple(_hit(passage, law, _read_on(passage, address, law, asked)) for passage in passages),
            lanes=_trace_lanes(passages),
            tool=tool,
        )
    )


def format_edition_answer(answer: EditionAnswer, law: LawSource, tool: str, notes: Sequence[str]) -> str:
    text = "\n".join([*notes, answer.text])
    if not answer.laws:
        return text
    hits = tuple(_binding_hit(binding, law) for binding in answer.laws)
    return render_grounding_block(
        GroundingBlock(preamble=text, degraded_banner="", hits=hits, lanes=citation_lanes(hits), tool=tool)
    )


BINDING_RECORD_NOTE = "Binding record of the base knowledge, not the wording of the law."


def _binding_hit(binding: BindingLaw, law: LawSource) -> GroundingHit:
    named = binding.address and binding.title in binding.address
    citation = binding.address if named else ", ".join(part for part in (binding.title, binding.address) if part)
    url = law.public_host(binding.source_url) if binding.source_url else ""
    return GroundingHit(
        citation_key=citation,
        file_name=citation,
        page=None,
        shelf=Shelf.BASE,
        collection="/".join((law.namespace, law.lookup.unplaced_collection, binding.territory)),
        doc_class=DOC_CLASS,
        display_title=binding.title,
        folder_path=None,
        clause=binding.address,
        score=SCORE_ADDRESSED,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=BINDING_RECORD_NOTE,
        body=binding.statement,
        public_url=url if law.addressable(url) else None,
        work_id=binding.work_id,
    )


def _preamble_lines(passages: list[Passage], address: Address, law: LawSource) -> list[str]:
    documents = len({(passage.collection, passage.title) for passage in passages})
    found = f"{len(passages)} passage" + ("s" if len(passages) != 1 else "")
    lines = [f"{found} in {documents} document" + ("s." if documents != 1 else ".")]
    if address.territory:
        lines.append(territory_sentence(address, law))
    if address.unread:
        lines.append(unread_sentence(address, law))
    return lines


def format_listing(listings: dict[str, str], address: Address, law: LawSource, tool: str, notes: Sequence[str]) -> str:
    sign, plural = law.section_sign, law.section_plural
    lines = [*notes, *listing_notes(listings, law)]
    if address.territory:
        lines.append(territory_sentence(address, law))
    return render_grounding_block(
        GroundingBlock(
            preamble="\n".join(lines),
            degraded_banner="",
            hits=(),
            lanes=(),
            tool=tool,
            coverage_gap=(
                f"no {sign} text was read, only the table of contents of the instrument; ask for one {sign} of it "
                f"by name, e.g. instrument='{sign} 1 <its title>'"
            ),
            trailer=f"Its {plural} (an index, not evidence):\n" + quote("\n\n".join(listings.values())),
        )
    )


def listing_notes(listings: dict[str, str], law: LawSource) -> list[str]:
    return [
        f"[{url} is the table of contents of its instrument: it names its {law.section_plural} and holds none of "
        "their text, so nothing of it is a passage.]"
        for url in listings
    ]


def unread_versions(trace, law: LawSource) -> list[str]:
    if not trace.as_of:
        return []
    unread = [c for c in trace.candidates if c.fetchable and not c.read_in(trace.fetched)]
    if not unread:
        return []
    labels = ", ".join(c.provision or c.citation_url for c in unread)
    return [
        f"Versions of {trace.as_of} found and not read in this call: {labels}. "
        f"Ask for each in a call of its own, with the same as_of; {law.wording.source} holds each as its own document."
    ]


def unread_sentence(address: Address, law: LawSource) -> str:
    to = law.grammar.range_word
    runs = _runs(address.unread)
    named = ", ".join(_run_label(run, law, to) for run in runs)
    return (
        f"[Only the first {len(address.provisions)} of the listed provisions were addressed; not read: {named}. "
        "Ask for them in a second call.]"
    )


def _runs(provisions: tuple) -> list[list]:
    runs: list[list] = []
    for provision in provisions:
        last = runs[-1][-1] if runs else None
        consecutive = (
            last is not None
            and last.kind == provision.kind
            and last.subsection == provision.subsection
            and provision.number.isdigit()
            and last.number.isdigit()
            and int(provision.number) == int(last.number) + 1
        )
        if consecutive:
            runs[-1].append(provision)
        else:
            runs.append([provision])
    return runs


def _run_label(run: list, law: LawSource, to: str) -> str:
    first = run[0]
    sign = law.display_sign(first.kind)
    tail = f" {law.grammar.subsection_label} {first.subsection}" if first.subsection else ""
    if len(run) == 1:
        return f"{sign} {first.number}{tail}"
    return f"{sign} {first.number}{tail} {to} {sign} {run[-1].number}{tail}"


def _read_on(passage: Passage, address: Address, law: LawSource, asked: LookupTrace) -> str | None:
    if not passage.rest:
        return None
    place = address.territory or (law.source.territory if address.national else passage.territory)
    return door_call(
        LAW_LOOKUP,
        instrument=passage.title,
        provisions=list(passage.rest),
        jurisdiction=place or None,
        application=asked.collection or None,
        as_of=asked.as_of or None,
    )


def _hit(passage: Passage, law: LawSource, read_on: str | None = None) -> GroundingHit:
    work_id, edition_id = _record_of(passage.url, law)
    body, truncated = _cut_body(passage.body)
    return GroundingHit(
        citation_key=passage.citation,
        file_name=passage.citation,
        page=None,
        shelf=Shelf.BASE,
        collection=passage.collection,
        doc_class=DOC_CLASS,
        display_title=passage.title,
        folder_path=None,
        clause=passage.clause_label or None,
        score=passage.score,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=passage.status_note or None,
        body=body,
        body_truncated=truncated,
        read_on=read_on,
        public_url=passage.url or None,
        revision=_revision(passage.version_date, passage.in_force),
        work_id=work_id,
        edition_id=edition_id,
    )


def _record_of(url: str, law: LawSource) -> tuple[str | None, str | None]:
    from agent.common.knowledge_context import turn_knowledge_context
    from agent.common.knowledge_context import use_for_source_ref

    context = turn_knowledge_context()
    for scheme in law.source.identifiers:
        value = law.source.identifier_at(url, scheme) if url else None
        use = use_for_source_ref(context, scheme, value) if value else None
        if use is not None:
            return use.work_id, use.edition_id
    return None, None


def _revision(stated: str, in_force: str) -> SourceRevision | None:
    since = parse_day(stated)
    said = InForceSaid(on=today().isoformat(), in_force=in_force == IN_FORCE_TODAY) if in_force else None
    if since is None and said is None:
        return None
    return SourceRevision(date=since.isoformat() if since else None, in_force_said=said)


def _cut_body(body: str) -> tuple[str, bool]:
    if not body.endswith(TRUNCATION_MARKER):
        return body, False
    return body[: -len(TRUNCATION_MARKER)], True


def _trace_lanes(passages: list[Passage]) -> tuple[TraceLane, ...]:
    chunks = [
        SimpleNamespace(
            file_name=passage.citation,
            page_number=None,
            content=passage.body,
            content_type=SimpleNamespace(value="text"),
            score=passage.score,
            metadata={"collection": passage.collection, "shelf": "base", "doc_class": DOC_CLASS},
        )
        for passage in passages
    ]
    return _trace_lanes_for_chunks(chunks, {}, {})


def lanes_for_hits(hits: Sequence[GroundingHit]) -> tuple[TraceLane, ...]:
    return trace_lanes_for_hits(list(hits))


def citation_lanes(hits: Sequence[GroundingHit]) -> tuple[TraceLane, ...]:
    chunks = [
        SimpleNamespace(
            file_name=hit.file_name,
            page_number=hit.page,
            content=hit.body,
            content_type=SimpleNamespace(value=hit.content_type),
            score=hit.score,
            metadata={"collection": hit.collection, "shelf": str(hit.shelf or Shelf.BASE), "doc_class": hit.doc_class},
        )
        for hit in hits
    ]
    return _trace_lanes_for_chunks(chunks, {}, {})

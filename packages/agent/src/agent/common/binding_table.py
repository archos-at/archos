from __future__ import annotations

import re
from collections.abc import Sequence

from agent.common.door_calls import LAW_LOOKUP
from agent.common.door_calls import door_call
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import editions_in_reach

BINDING_SOURCE = "Read from the base knowledge's binding relations, the data project-get `view: base` shows."

_YEAR_SUFFIX = re.compile(r"-\d{4}$")
_EDITION_WORDS = r"(?:ausgabe|ausgaben|edition|editions|fassung|version)"
_BINDING_WORDS = (
    r"(?:gilt|gelten|verbindlich|bindend|massgeblich|anzuwenden|in kraft|binds|binding|in force|applies|apply)"
)
_ASKS_WHICH_BINDS = re.compile(
    rf"\b{_EDITION_WORDS}\b.*\b{_BINDING_WORDS}\b|\b{_BINDING_WORDS}\b.*\b{_EDITION_WORDS}\b", re.IGNORECASE
)


def _fold(text: str) -> str:
    folded = text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", folded.replace("richtlinie", "rl")).strip("-")


def family_of(edition_id: str) -> str:
    return _YEAR_SUFFIX.sub("", edition_id.removeprefix("edition:"))


def family_in(question: str, editions: Sequence[EditionBindings]) -> tuple[EditionBindings, ...]:
    asked = f"-{_fold(question)}-"
    families = {family_of(edition.edition_id) for edition in editions if edition.bindings or not edition.interprets}
    named = [family for family in families if f"-{family}-" in asked or f"-{family.replace('-rl-', '-')}-" in asked]
    family = max(named, key=len, default="")
    own = (edition for edition in editions if family and family_of(edition.edition_id) == family)
    return tuple(sorted(own, key=lambda edition: edition.edition_id))


def asks_which_edition_binds(question: str) -> bool:
    return _ASKS_WHICH_BINDS.search(question or "") is not None


def _when(binding: EditionBinding) -> str:
    if binding.until:
        return f" from {binding.since or 'an unknown day'} to {binding.until}"
    return f" since {binding.since}" if binding.since else ""


def bound_by(binding: EditionBinding, *, with_title: bool = True) -> str:
    since = _when(binding)
    if not binding.address or binding.title in binding.address or not with_title:
        return f"binding{since} by {binding.address or binding.title}{deviating(binding)}"
    return f"binding{since} by {binding.address} ({binding.title}){deviating(binding)}"


def deviating(binding: EditionBinding) -> str:
    return f", with deviations ({'; '.join(binding.deviations)})" if binding.deviations else ""


def readable(provision: str) -> bool:
    return provision.startswith("§")


def provision_call(provision: str, territory: str, as_of: str | None = None) -> str:
    if not readable(provision):
        return f"{provision} is not a § of consolidated law, which law-lookup reads; quote it from its binding record."
    return door_call(LAW_LOOKUP, question=provision, instrument=provision, jurisdiction=territory, as_of=as_of)


TRANSITION_QUESTION = "Schlussbestimmungen, Inkrafttreten und Übergangsbestimmungen für anhängige Verfahren"
DEVIATIONS_QUESTION = "Abweichungen und Maßgaben zur {work}"


def law_text_call(question: str, binding: EditionBinding, as_of: str | None) -> str:
    return door_call(
        LAW_LOOKUP,
        question=question,
        instrument=binding.title,
        jurisdiction=binding.territory,
        as_of=as_of if binding.until else None,
    )


def unrecorded_deviations(editions: Sequence[EditionBindings], day: str, land: str) -> list[str]:
    bindings = [
        (edition, binding)
        for edition in editions
        for binding in edition.bindings
        if not land or binding.territory == land
    ]
    if not bindings or any(binding.deviations for _edition, binding in bindings):
        return []
    work = family_name(editions)
    return [
        f"The binding data records no deviation of {binding.law} from {work} in {binding.territory}; "
        f"whether it makes {work} binding with deviations stands in its text: "
        f"{law_text_call(DEVIATIONS_QUESTION.format(work=work), binding, day or edition.law_until(binding))}"
        for edition, binding in bindings
    ]


def deviation_calls(editions: Sequence[EditionBindings], day: str = "", land: str = "") -> list[str]:
    calls = dict.fromkeys(
        provision_call(named, binding.territory, day or edition.law_until(binding))
        for edition in editions
        for binding in edition.bindings
        if not land or binding.territory == land
        for named in binding.deviations
    )
    return [f"The deviations' wording: {call}" for call in calls]


def by_land(editions: Sequence[EditionBindings]) -> list[str]:
    rows = sorted(
        ((binding.territory, edition, binding) for edition in editions for binding in edition.bindings),
        key=lambda row: (row[0], row[1].edition_id),
    )
    return [f"- {land}: {edition.label}, {bound_by(binding, with_title=False)}" for land, edition, binding in rows]


def family_name(editions: Sequence[EditionBindings]) -> str:
    first = editions[0]
    return first.designation or first.title or first.name


def binding_lead(query: str) -> str:
    if not asks_which_edition_binds(query):
        return ""
    editions = family_in(query, editions_in_reach())
    lines = [*by_land(editions), *deviation_calls(editions)]
    if not lines:
        return ""
    head = f"Which edition of {family_name(editions)} binds, by Land. {BINDING_SOURCE} law-lookup answers the same:"
    return "\n".join([head, *lines]) + "\n\n"

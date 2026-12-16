from __future__ import annotations

import re

from agent.common.knowledge_context import EditionBindings
from agent.common.knowledge_context import editions_in_reach
from agent.knowledge.law_lookup.address import Address

_ASKS_EDITION = re.compile(
    r"\b(ausgabe|ausgaben|edition|editions|fassung|version|gilt|gelten|verbindlich|bindend|massgeblich|"
    r"anzuwenden|binds|binding|in force|applies|apply)\b",
    re.IGNORECASE,
)
_YEAR_SUFFIX = re.compile(r"-\d{4}$")


def _fold(text: str) -> str:
    folded = text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", folded.replace("richtlinie", "rl")).strip("-")


def family_of(edition_id: str) -> str:
    return _YEAR_SUFFIX.sub("", edition_id.removeprefix("edition:"))


def _family_in(question: str, families: set[str]) -> str:
    asked = f"-{_fold(question)}-"
    named = [family for family in families if f"-{family}-" in asked or f"-{family.replace('-rl-', '-')}-" in asked]
    return max(named, key=len, default="")


def _reading(edition: EditionBindings) -> str:
    where = ", ".join(edition.binding_in) or "keinem Land"
    return f"{edition.label} ({edition.edition_id}): verbindlich in {where}"


def edition_in_force_answer(question: str, address: Address, *, reads_past_day: bool) -> str | None:
    if address.has_section or reads_past_day or not _ASKS_EDITION.search(question or ""):
        return None
    editions = editions_in_reach()
    family = _family_in(question, {family_of(edition.edition_id) for edition in editions})
    if not family:
        return None
    own = sorted(
        (edition for edition in editions if family_of(edition.edition_id) == family), key=lambda e: e.edition_id
    )
    territory = address.territory
    binding = [edition for edition in own if territory and territory in edition.binding_in]
    head = "Read from the base knowledge's binding relations, the data project-get `view: base` shows."
    if territory and len(binding) == 1:
        edition = binding[0]
        named = f"{edition.label} ({edition.edition_id})"
        return f"{head}\nIn {territory} the edition in force is {named}. No search was made."
    if territory and binding:
        listed = "\n".join(_reading(edition) for edition in binding)
        return f"{head}\nMore than one edition binds in {territory}:\n{listed}"
    where = (
        f"No edition binds in {territory}.\n" if territory else "No Land was named; each edition binds where listed.\n"
    )
    return f"{head}\n{where}" + "\n".join(_reading(edition) for edition in own)

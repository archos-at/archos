from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import create_model

from agent.common.tool_calls import CONCLUSION_DESCRIPTION
from agent.knowledge.law_lookup.source import LawSource

_KIND_WORDS = (
    ("case_law", "case law"),
    ("gazette", "the authentic gazettes"),
    ("draft", "drafts"),
    ("decree", "decrees"),
)


def _ids(law: LawSource, kind: str) -> str:
    return "/".join(f'"{c.id}"' for c in law.lookup.collections if c.kind == kind)


def _collections_line(law: LawSource) -> str:
    parts = [f"{ids} for {words}" for kind, words in _KIND_WORDS if (ids := _ids(law, kind))]
    return ", ".join(parts)


def _document_host(law: LawSource) -> str:
    access = law.access
    operation = access.operation(law.lookup.document)
    return urlparse(operation.base_url or access.config.base_url).hostname or law.source.hosts[0]


def describe(law: LawSource) -> str:
    name, word = law.wording.source, law.wording.subdivision
    units = "/".join(unit.forms[0] for unit in law.lookup.locus.units)
    return (
        f"Answers a legal question from {name} with the provisions themselves: the national "
        f"statutes, each {word}'s statutes (building codes among them) and court decisions. Office uploads and "
        "the technical guidelines are knowledge_search's.\n"
        f"One call reads the address out of the question ({units}, the named law, the {word}), finds the law in "
        f"the verified catalogue or searches {name} live, reads at most two documents and cuts out the provisions "
        "that answer; no document number is needed.\n"
        "Returns passages, each headed by its id `[S…]`, which the answer cites, with Source, Dokumentart, Punkt, "
        "Citation and the provision's text. A miss says what was searched, which "
        f"{word} was assumed and where that came from, what matched but was not read, and one concrete retry."
    )


def input_model(law: LawSource) -> type[BaseModel]:
    wording = law.wording
    name, word = wording.source, wording.subdivision
    sign, plural = law.section_sign, law.section_plural
    choices = law.lookup.territory.choices[:2] if law.lookup.territory else ()
    examples = ", ".join(f'"{choice}"' for choice in choices)
    conjunction = law.lookup.locus.conjunctions[0] if law.lookup.locus.conjunctions else ","
    work = wording.example_work
    language = wording.language or law.lookup.language

    def text(description: str) -> Any:
        return Field(default="", description=description)

    return create_model(
        "LawLookupInput",
        __config__=ConfigDict(extra="forbid"),
        question=(
            str,
            Field(description=f"The legal question in {language}, as the person means it, not a search string."),
        ),
        conclusion=(str, text(CONCLUSION_DESCRIPTION)),
        jurisdiction=(
            str,
            text(
                f"The {word} ({examples}, …). Omitted, it is taken from `instrument`, the question, then the "
                "project's site, and the answer says which."
            ),
        ),
        instrument=(
            str,
            text(
                f'An address: "{work}", "{sign} 63 {work}", a {name} document number or a {_document_host(law)} '
                f"URL. A named {sign} is cut out by its number, deterministically; up to six in one call "
                f'("{plural} 75 {conjunction} 81 {work}"), and past six it names those it did not read. A line of '
                "the project's legal basis that names a route address gives the instrument of its route: pass it "
                "verbatim."
            ),
        ),
        application=(
            str,
            text(f"Only for the non-statute collections: {_collections_line(law)}. Empty for statute law."),
        ),
        as_of=(
            str,
            text(
                "YYYY-MM-DD: the text in force on that day (a submission's filing day). A past day is read only "
                f"from {name} version documents of that day, a miss rather than today's text; today or a later day "
                "reads today's text and says so. Which law and edition bind on that day is the project's legal "
                "basis (project-base-get with asOf); `as_of` reads that law's text as it stood."
            ),
        ),
    )

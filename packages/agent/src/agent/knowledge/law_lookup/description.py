from __future__ import annotations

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
    sign, plural, work = law.section_sign, law.section_plural, law.wording.example_work
    choices = law.lookup.territory.choices[:2] if law.lookup.territory else ()
    conjunction = law.lookup.locus.conjunctions[0] if law.lookup.locus.conjunctions else ","
    examples = ", ".join(f'"{choice}"' for choice in choices)
    return (
        f"Answers a legal question from {name} with the provisions themselves: the national statutes, each "
        f"{word}'s statutes (building codes among them) and court decisions. Office uploads and the technical "
        "guidelines are knowledge_search's.\n"
        f"One call reads the address out of the question ({units}, the named law, the {word}), finds the law in "
        f"the verified catalogue or searches {name} live, reads at most two laws and cuts out the provisions "
        f"that answer; no document number is needed. A law named with its {word} in the title, or by a name the "
        "binding data knows, is found by its own title.\n"
        f"`question`: in {law.wording.language or law.lookup.language}, as the person means it, not a search "
        "string. "
        f'`instrument`: a law\'s name ("{work}"), with a {sign} ("{sign} 63 {work}"; up to six, '
        f'"{plural} 75 {conjunction} 81 {work}", and past six it names those it did not read), a {name} document '
        f"number or a {_document_host(law)} URL; a {sign} named is cut out by its number, and one not found is named "
        "with the reason; a route address from "
        "the project's legal basis goes in verbatim. "
        f"`jurisdiction`: the {word} ({examples}, …); omitted, it comes from `instrument`, the question, then the "
        "project's site, and the answer says which. "
        f"`as_of`: YYYY-MM-DD, the version in force that day (a filing day); today or later reads today's text and "
        f"says so; a past day is read only from {name} version documents of that day, a miss rather than today's "
        "text; which edition of a guideline bound that day is read from the binding data, each edition's period "
        "with it, and which law binds that day is the project's legal basis (`project-get` "
        f"`view: base` with asOf). `application`: only for {_collections_line(law)}.\n"
        "Returns the provisions read, under the law they stand in, each headed by its id `[S…]`, which the answer "
        f"cites, and its {sign} with the day of its version, the wording in lines that start with `> `; it says "
        "whether each version is in force today, and that a later law replaced one named by an earlier year. A miss "
        f"says what was searched, which {word} was assumed and where "
        "that came from, what matched but was not read, and one concrete retry."
    )


def input_model(law: LawSource) -> type[BaseModel]:
    return create_model(
        "LawLookupInput",
        __config__=ConfigDict(extra="forbid"),
        question=(str, ...),
        conclusion=(str, Field(default="", description=CONCLUSION_DESCRIPTION)),
        jurisdiction=(str, ""),
        instrument=(str, ""),
        application=(str, ""),
        as_of=(str, ""),
    )

from __future__ import annotations

from typing import Literal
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


def _collections_line(law: LawSource) -> str:
    parts = [
        "/".join(f'"{c.id}"' for c in law.lookup.collections if c.kind == kind) + f" for {words}"
        for kind, words in _KIND_WORDS
        if any(c.kind == kind for c in law.lookup.collections)
    ]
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
    examples = ", ".join(f'"{choice}"' for choice in choices)
    conjunction = law.lookup.locus.conjunctions[0] if law.lookup.locus.conjunctions else ","
    language = law.wording.language or law.lookup.language
    return (
        f"Reads {name} ({law.source.title}) at its official source by explicit citation; it never parses a question.\n"
        f'`view`: "passages" (default) fetches a law and returns the addressed provisions; "editions" reads the '
        f"base knowledge's binding data for a work in a {word}, without searching {name}.\n"
        f'`instrument`: the law\'s title ("{work}"), a document number or a {_document_host(law)} URL; for '
        '"editions" the work\'s title or designation (e.g. a guideline family). Put sections in `provisions`, '
        "not here.\n"
        f'`provisions`: explicit citations in {language} ({units}), up to six, e.g. "{sign} 63", '
        f'"{sign} 63 Abs 1" or "{plural} 75 {conjunction} 81 {work}"; each is cut out by its number and subsection. '
        f"Omitted with a law that has "
        f"sections, returns its table of contents as an index, never a guess; a provision not printed is named "
        f"with the reason.\n"
        f"`query`: search terms in {language} only when the law is not named or not addressable; never parsed for a "
        f"section, date or {word}.\n"
        f"`jurisdiction`: the {word} ({examples}, …, or its territory id); omitted, this turn's project site or the "
        f"office's default place; an unknown or ambiguous value is refused with the names it accepts.\n"
        f"`as_of`: YYYY-MM-DD, the version in force that day; today or later reads today's text and says so, a past "
        f"day reads only that day's versions (a miss rather than today's text).\n"
        f"`application`: only for {_collections_line(law) or 'other collections'}; default statutes.\n"
        f"Returns numbered passages under their law, each with its id, clause, version day and in-force state, text "
        f"in lines that start with `> `; a script-run `sources` holds the same records. A miss says what was searched, "
        f"which {word} was assumed and from where, what matched but was not read, and one concrete retry. "
        f'"editions" answers with the binding rows and periods for that {word} and day.'
    )


def input_model(law: LawSource) -> type[BaseModel]:
    collections = tuple(c.id for c in law.lookup.collections)
    application_type = Literal[("", *collections)]
    return create_model(
        "LawLookupInput",
        __config__=ConfigDict(extra="forbid"),
        view=(Literal["passages", "editions"], Field(default="passages")),
        instrument=(str, Field(default="")),
        provisions=(list[str], Field(default_factory=list, max_length=6)),
        query=(str, Field(default="")),
        jurisdiction=(str, Field(default="")),
        as_of=(str, Field(default="")),
        application=(application_type, Field(default="")),
        conclusion=(str, Field(default="", description=CONCLUSION_DESCRIPTION)),
    )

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
    base_url = (operation.base_url or access.config.base_url) if operation else ""
    return urlparse(base_url).hostname or law.source.hosts[0]


def describe(law: LawSource) -> str:
    name, word = law.wording.source, law.wording.subdivision
    units = "/".join(unit.forms[0] for unit in law.lookup.locus.units)
    sign, plural, work = law.section_sign, law.section_plural, law.wording.example_work
    choices = law.lookup.territory.choices[:2] if law.lookup.territory else ()
    examples = ", ".join(f'"{choice}"' for choice in choices)
    language = law.wording.language or law.lookup.language
    return (
        f"Reads {name} ({law.source.title}) at its official source by explicit citation; it never parses a question.\n"
        f'`view`: "passages" (default) fetches a law and returns the addressed provisions; "editions" reads the '
        f"base knowledge's binding data for a work in a {word}, without searching {name}.\n"
        f'`instrument`: the law\'s title ("{work}"), a document number or a {_document_host(law)} URL; for '
        '"editions" the work\'s title or designation (e.g. a guideline family). Put sections in `provisions`, '
        "not here.\n"
        f'`provisions`: explicit citations in {language} ({units}), up to six, e.g. "{sign} 63", '
        f'"{sign} 63 Abs 1" or "{plural} 75 and 81 {work}"; each is cut out by its number and subsection. '
        f"Omitted with a law that has "
        f"sections, returns its table of contents as an index, never a guess; a provision not printed is named "
        f"with the reason.\n"
        f"`query`: search words in {language}, answered with the text of the provisions that hold every one of them, "
        f"in `instrument` when it is named and else in all law in force; one word the law itself uses finds most, and "
        f"it is never parsed for a section, date or {word}.\n"
        f"`jurisdiction`: the {word} ({examples}, …, or its territory id), or {law.source.territory} for national law; "
        f"omitted, this turn's project site, and without one pass it, or ask the person where the project is; "
        f"an unknown or ambiguous value is refused with the names it accepts.\n"
        f"`as_of`: YYYY-MM-DD, the version in force that day; today or later reads today's text and says so, a past "
        f"day reads only that day's versions (a miss rather than today's text).\n"
        f"`application`: only for {_collections_line(law) or 'other collections'}; default statutes.\n"
        f"Returns numbered passages under their law, each with its id, clause, version day and in-force state, text "
        f"in lines that start with `> `; a script-run `sources` holds the same records. A miss says what was searched, "
        f"which {word} was assumed and from where, what matched but was not read, and one concrete retry. "
        f'"editions" answers with the binding rows and periods for that {word} and day.'
    )


_VIEW_DESCRIPTION = (
    "`passages` fetches a law and its addressed provisions; `editions` reads the base knowledge’s "
    "binding data for a work in a jurisdiction."
)
_INSTRUMENT_DESCRIPTION = (
    "The law’s title, a document number or a URL; for `view: editions` the work’s title or designation "
    "(e.g. a guideline family). Put sections in `provisions`, not here."
)
_PROVISIONS_DESCRIPTION = (
    'Explicit citations in the law’s language, up to six, e.g. "§ 63", "§ 63 Abs 1" or '
    '"§§ 75 and 81 ABGB"; each is cut out by its number and subsection.'
)
_QUERY_DESCRIPTION = (
    "Search words in the law’s language; the answer is the text of the provisions that hold every one of them. "
    "Never parsed for a section, date or jurisdiction."
)
_JURISDICTION_DESCRIPTION = (
    "The state, or the country for national law (a full name, alias or territory id), or empty for this "
    "turn’s project site, and without one pass it, or ask the person where the project is; an unknown or "
    "ambiguous value is refused with the names it accepts. Never guessed from `query`."
)
_AS_OF_DESCRIPTION = (
    "YYYY-MM-DD, the version in force that day; today or later reads today’s text and says so, a past "
    "day reads only that day’s versions."
)


def input_model(law: LawSource) -> type[BaseModel]:
    collections = tuple(c.id for c in law.lookup.collections)
    application_type = Literal[("", *collections)]
    return create_model(
        "LawLookupInput",
        __config__=ConfigDict(extra="forbid"),
        view=(Literal["passages", "editions"], Field(default="passages", description=_VIEW_DESCRIPTION)),
        instrument=(str, Field(default="", description=_INSTRUMENT_DESCRIPTION)),
        provisions=(list[str], Field(default_factory=list, max_length=6, description=_PROVISIONS_DESCRIPTION)),
        query=(str, Field(default="", description=_QUERY_DESCRIPTION)),
        jurisdiction=(str, Field(default="", description=_JURISDICTION_DESCRIPTION)),
        as_of=(str, Field(default="", description=_AS_OF_DESCRIPTION)),
        application=(
            application_type,
            Field(default="", description="Which law collection to search; default statutes."),
        ),
        conclusion=(str, Field(default="", description=CONCLUSION_DESCRIPTION)),
    )

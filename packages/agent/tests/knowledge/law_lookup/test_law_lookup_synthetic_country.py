from __future__ import annotations

import pytest
from agent_testing.law_lookup_parity import Case
from agent_testing.law_lookup_parity import Upstream
from agent_testing.law_lookup_parity import run_law_lookup
from public_sources.source import parse_released_source

from agent.knowledge.law_lookup.ingest import safe_document_name
from agent.knowledge.law_lookup.source import law_source_from_record

pytestmark = pytest.mark.asyncio

_HOST = "gazette.xa.example"
_CODE_URL = f"https://{_HOST}/building-code"
_PAGE = """<!DOCTYPE html><html><head><title>Building Code of Xanadu</title></head><body>
<h1>Building Code of Xanadu</h1>
<section><span class="nr">§ 1</span><h2>Scope</h2><p>This code applies to every building in Xanadu.</p></section>
<section><span class="nr">§ 2</span><h2>Heights</h2><p>No building in Xanadu is higher than the palace.</p></section>
</body></html>"""

XA_GAZETTE = {
    "id": "xa-gazette",
    "title": "Gazette of Xanadu",
    "territory": "XA",
    "protocol": "web_document",
    "format": "html_statute",
    "hosts": [_HOST],
    "data_flow": "public_only",
    "terms": {"url": f"https://{_HOST}/terms", "licence": "public_open", "checked": "2026-11-01"},
    "access": {"documents": [{"id": "code", "url": _CODE_URL, "title": "Building Code"}]},
    "engine": {"unit": "//section", "number": "./span[@class='nr']", "heading": "./h2", "title": "//h1"},
    "lookup": {
        "language": "en",
        "locus": {
            "units": [{"sign": "§", "forms": ["§"], "repeatable": True, "word": False}],
            "subsection": ["para"],
            "conjunctions": ["and"],
            "range_words": ["to"],
        },
        "collections": [{"id": "code", "kind": "statute"}],
        "wording": {"source": "Gazette", "subdivision": "province", "language": "English"},
    },
}


def _upstream() -> Upstream:
    return Upstream(responses={_CODE_URL: {"content_type": "text/html; charset=utf-8", "body": _PAGE}})


async def test_a_turn_in_xa_reads_the_provision_from_its_gazette():
    case = Case("xa", {"instrument": "Building Code", "provisions": ["§ 2"]})

    result = await run_law_lookup(case, _upstream(), turn_record=XA_GAZETTE)

    assert result.requested == (_CODE_URL,)
    assert "No building in Xanadu is higher than the palace." in result.output
    assert "This code applies" not in result.output
    assert "§ 2" in result.output


async def test_a_provision_the_gazette_does_not_hold_is_a_miss_in_its_own_words():
    case = Case("xa-miss", {"instrument": "Building Code", "provisions": ["§ 9"]})

    result = await run_law_lookup(case, _upstream(), turn_record=XA_GAZETTE)

    assert result.output.startswith('"Building Code" has no § 9 in force today.')


async def test_a_text_kept_for_the_conversation_is_named_without_a_document_path():
    law = law_source_from_record(parse_released_source(XA_GAZETTE))

    assert safe_document_name(_CODE_URL, "Building Code", law) == "xa-gazette_Building_Code.txt"


_NUMBERED_URL = f"{_CODE_URL}?nr=42"


def _numbered(declares: dict) -> dict:
    documents = [{"id": "code", "url": _NUMBERED_URL, "title": "Building Code"}]
    return {**XA_GAZETTE, "identifiers": declares, "access": {"documents": documents}}


def _code_use(value: str):
    from agent.common.knowledge_context import EditionUse
    from agent.common.knowledge_context import SourceRef

    ref = SourceRef(scheme="xa_gazette_number", value=value)
    return EditionUse(work_id="work:xa-code", edition_id=None, role="binding", via="territory", source_refs=(ref,))


@pytest.mark.parametrize(
    ("declares", "carried", "work"),
    [
        ({"xa_gazette_number": {"query": "nr"}}, "42", "work:xa-code"),
        ({"xa_gazette_number": {"query": "nr"}}, "43", None),  # the records name another number
        ({}, "42", None),  # the source declares no scheme: an address decides nothing
    ],
)
async def test_a_passage_from_the_gazette_finds_its_work_by_a_scheme_only_records_name(declares, carried, work):
    case = Case("xa-numbered", {"instrument": "Building Code", "provisions": ["§ 2"]})
    upstream = Upstream(responses={_NUMBERED_URL: {"content_type": "text/html; charset=utf-8", "body": _PAGE}})

    result = await run_law_lookup(case, upstream, turn_record=_numbered(declares), uses=(_code_use(carried),))

    assert "No building in Xanadu is higher than the palace." in result.output
    assert {record[3] for record in result.records} == {work}

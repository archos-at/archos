from __future__ import annotations

import re

from public_sources import access_for
from public_sources import get_source
from public_sources.client import SourceClient
from public_sources.client import SourceRequestError
from public_sources.engines.ris_xml import RisHit

RIS_SOURCE_ID = "at-ris"
_ACCESS = access_for(get_source(RIS_SOURCE_ID))

_TITLES_PAGE_SIZE = 50


def federal_state_param(federal_state: str) -> str:
    return _ACCESS.table("federal_state").lookup(federal_state) if federal_state else ""


async def hits_titled(client: SourceClient, title: str, application: str, federal_state: str = "") -> list[RisHit]:
    args = {
        "application": application,
        "title": title,
        "federal_state": federal_state,
        "page_size": str(_TITLES_PAGE_SIZE),
    }
    hits: list[RisHit] = []
    page = 1
    while True:
        result = await client.search({**args, "page": str(page)})
        hits.extend(result.hits)
        if len(hits) >= result.total or not result.hits:
            return hits
        page += 1


def build_document_url(reference: str, application: str = "") -> str:
    reference = reference.strip()
    if not re.fullmatch(r"[A-Za-z0-9_.\-]+", reference):
        raise SourceRequestError(
            f"'{reference}' is neither a RIS URL nor a document number. "
            "Pass a document number (e.g. NOR40217157) or a https://www.ris.bka.gv.at/... URL."
        )

    segment = _ACCESS.table("document_segment").lookup(application)
    if not segment:
        prefixes = _ACCESS.table("document_prefix").values
        upper = reference.upper()
        segment = next((value for prefix, value in prefixes.items() if upper.startswith(prefix)), "")
    if not segment:
        raise SourceRequestError(
            f"Cannot determine the RIS application for document number '{reference}'. "
            "Pass the 'application' argument (e.g. BrKons, LrKons, Vfgh, Vwgh, Justiz, Bvwg, Lvwg) "
            "or the document's URL."
        )

    return _ACCESS.url("document", {"segment": segment, "reference": reference})

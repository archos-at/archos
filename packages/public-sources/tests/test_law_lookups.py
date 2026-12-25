import httpx
import pytest
from public_sources.client import SourceClient
from public_sources.client import SourceRequestError
from public_sources.law_lookups import RIS_SOURCE_ID
from public_sources.law_lookups import build_document_url
from public_sources.law_lookups import hits_titled


class TestBuildDocumentUrl:
    def test_infers_segment_from_prefix(self):
        url = build_document_url("NOR40217157")

        assert url == "https://www.ris.bka.gv.at/Dokumente/Bundesnormen/NOR40217157/NOR40217157.html"

    def test_explicit_application_wins(self):
        url = build_document_url("LKT40001234", application="LrKons")

        assert url == "https://www.ris.bka.gv.at/Dokumente/Landesnormen/LKT40001234/LKT40001234.html"

    def test_rejects_garbage_reference(self):
        with pytest.raises(SourceRequestError, match="neither a RIS URL nor a document number"):
            build_document_url("not a doc number!")

    def test_unknown_prefix_without_application_raises(self):
        with pytest.raises(SourceRequestError, match="Cannot determine the RIS application"):
            build_document_url("XYZ123")


def _page(total: int, numbers: list[str]) -> dict:
    return {
        "OgdSearchResult": {
            "OgdDocumentResults": {
                "Hits": {"#text": str(total)},
                "OgdDocumentReference": [
                    {"Data": {"Metadaten": {"Technisch": {"ID": number, "Applikation": "LrKons"}}}}
                    for number in numbers
                ],
            }
        }
    }


async def test_a_title_is_searched_page_by_page_until_every_hit_is_read():
    pages = {"1": _page(3, ["LWI1", "LWI2"]), "2": _page(3, ["LWI3"])}
    asked: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append(dict(request.url.params))
        return httpx.Response(200, json=pages[request.url.params["Seitennummer"]])

    client = SourceClient(RIS_SOURCE_ID, transport=httpx.MockTransport(handler))
    hits = await hits_titled(client, "Bauordnung für Wien", "LrKons", "Wien")

    assert [hit.document_number for hit in hits] == ["LWI1", "LWI2", "LWI3"]
    assert asked[0] == {
        "Applikation": "LrKons",
        "DokumenteProSeite": "Fifty",
        "Seitennummer": "1",
        "Titel": "Bauordnung für Wien",
        "Bundesland.SucheInWien": "true",
    }

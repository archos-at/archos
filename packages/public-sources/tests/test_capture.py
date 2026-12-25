from __future__ import annotations

import hashlib

import httpx
import pytest
from public_sources import routing
from public_sources.capture import CaptureError
from public_sources.capture import capture_page
from public_sources.capture import page_text
from public_sources_testing import SOURCES_DIR

PAGE = (
    "<html><head><title>RIS</title><script>var x = 'Baupolizei';</script></head>"
    "<body><h1>Bauordnung für Wien</h1><p>§ 1.  Die   Baubehörde\n erster Instanz</p></body></html>"
).encode()


@pytest.fixture(autouse=True)
def _sources(monkeypatch):
    monkeypatch.setenv("PUBLIC_SOURCES_DIR", str(SOURCES_DIR))
    monkeypatch.delenv(routing.ENV_FETCHER_URL, raising=False)


def _network(handler):
    return httpx.MockTransport(handler)


async def test_captures_the_bytes_digest_and_the_text_a_person_reads():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, headers={"content-type": "text/html; charset=utf-8"}, content=PAGE)

    url = "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006"
    page = await capture_page("at-ris", url, inner=_network(handler))
    assert page.sha256 == hashlib.sha256(PAGE).hexdigest()
    assert page.size == len(PAGE)
    assert page.text is not None
    assert "Bauordnung für Wien" in page.text
    assert "§ 1. Die Baubehörde" in page.text
    assert "Baupolizei" not in page.text  # a script is no text a person reads
    assert [request.method for request in seen] == ["GET"]


async def test_refuses_a_url_off_the_source_hosts_before_anything_is_sent():
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover - never reached
        raise AssertionError("sent")

    with pytest.raises(CaptureError) as refused:
        await capture_page("at-ris", "https://example.org/made-up-statute.html", inner=_network(handler))
    assert refused.value.status == 403


async def test_refuses_a_redirect_off_the_source_hosts():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "https://evil.example/page"})

    with pytest.raises(Exception) as refused:
        await capture_page("at-ris", "https://www.ris.bka.gv.at/x", inner=_network(handler))
    assert "not on a host of source" in str(refused.value)


async def test_an_upstream_error_is_no_capture():
    with pytest.raises(CaptureError) as failed:
        await capture_page("at-ris", "https://www.ris.bka.gv.at/x", inner=_network(lambda _: httpx.Response(503)))
    assert failed.value.status == 502


def test_a_pdf_has_no_text_and_plain_text_is_kept():
    assert page_text(b"%PDF-1.7", "application/pdf") is None
    assert page_text(b"Wien", "text/plain") == "Wien"


@pytest.mark.parametrize(
    ("head", "content_type"),
    [
        ('<html><head><meta charset="iso-8859-1"></head>', "text/html"),
        (
            '<html><head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1"></head>',
            "text/html",
        ),
        ('<?xml version="1.0" encoding="iso-8859-1"?><html>', "application/xhtml+xml"),
    ],
)
def test_a_page_that_names_its_charset_only_in_its_markup_keeps_its_umlauts(head, content_type):
    page = f"{head}<body><p>§ 5 Gebäude müssen für Türen</p></body></html>".encode("iso-8859-1")
    assert page_text(page, content_type) == "§ 5 Gebäude müssen für Türen"


def test_the_charset_of_the_header_goes_before_the_one_in_the_markup_and_an_unknown_one_is_read_as_utf_8():
    page = '<html><head><meta charset="{}"></head><body><p>Gebäude</p></body></html>'
    assert page_text(page.format("iso-8859-1").encode(), "text/html; charset=utf-8") == "Gebäude"
    assert page_text(page.format("no-such-charset").encode(), "text/html") == "Gebäude"
    assert page_text(b'<meta charset="iso-8859-1"> \xc3\xa4', "text/plain") == '<meta charset="iso-8859-1"> ä'


def test_a_block_inside_a_block_starts_a_line_of_its_own():
    page = b"<div>Abstand der Geb.<p>Die Hoehe ist</p>frei</div><ul><li>eins<ul><li>zwei</li></ul></li></ul>"
    assert page_text(page, "text/html") == "Abstand der Geb.\nDie Hoehe ist\nfrei\neins\nzwei"

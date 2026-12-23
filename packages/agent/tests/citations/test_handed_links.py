from __future__ import annotations

import json

import pytest

from agent.citations.handed_links import HandedLinks
from agent.citations.handed_links import links_in
from agent.citations.sanitize import sanitize_report

PAGE = "https://app.notion.com/p/43ff7d06a84d81239f93c506d99f8f43?pvs=204"
OTHER = "https://evil.example.org/collect?data=secret"


def handed(*urls: str) -> HandedLinks:
    links = HandedLinks()
    links.add(urls)
    return links


def shown(text: str, *urls: str) -> str:
    return sanitize_report(text, handed(*urls)).sanitized_report


@pytest.mark.parametrize(
    ("written", "read"),
    [
        (f"Hier ist die Seite [test Friends]({PAGE}).", f"Hier ist die Seite [test Friends]({PAGE})."),
        (f"Hier: [**test Friends**]({PAGE})", f"Hier: [**test Friends**]({PAGE})"),
        (f"Die Seite: {PAGE}.", f"Die Seite: {PAGE}."),
        (f"Die Seite: <{PAGE}>", f"Die Seite: <{PAGE}>"),
        (f"- [a]({PAGE})\n- [b]({OTHER})", f"- [a]({PAGE})\n- b"),
        (f"![Bild]({PAGE})", f"[Bild]({PAGE})"),
        (f"[https://bank.example.org]({PAGE})", PAGE),
    ],
)
def test_a_link_a_service_answered_with_reaches_the_reader(written: str, read: str) -> None:
    assert shown(written, PAGE) == read


@pytest.mark.parametrize(
    "url", [OTHER, PAGE + "&data=secret", PAGE.replace("app.", "app.evil."), "http://x.example.org"]
)
def test_a_link_no_service_answered_with_is_still_taken_out(url: str) -> None:
    assert shown(f"Siehe [hier]({url}) oder {url} dort", PAGE) == "Siehe hier oder dort"


def test_an_address_with_brackets_stays_whole() -> None:
    url = "https://de.wikipedia.org/wiki/Wien_(Begriff)"
    assert shown(f"Siehe [Wien]({url}).", *links_in(json.dumps({"url": url}))) == f"Siehe [Wien]({url})."


def test_a_cited_source_stays_a_number_beside_a_handed_link() -> None:
    source = "https://ok.example.org/a"
    text = f"Belegt [1], siehe {source} und [die Seite]({PAGE}).\n\n## Quellen\n- [1] [Web] Eine Seite – {source}\n"
    assert shown(text, PAGE).startswith(f"Belegt [1], siehe [1] und [die Seite]({PAGE}).")


@pytest.mark.parametrize(
    "said",
    [
        json.dumps({"pages": [{"url": PAGE}]}),
        json.dumps({"text": f'<page url="{PAGE}">x</page>\nmehr'}),
        f'{json.dumps({"text": f"Siehe {PAGE}"})}\n{{"noch": "etwas"}}',
        f"Created: {PAGE}.\nDone",
        f"[Page]({PAGE})",
    ],
)
def test_the_links_are_read_out_of_what_the_service_said(said: str) -> None:
    assert links_in(said) == [PAGE]


@pytest.mark.parametrize(
    "url",
    [
        "http://plain.example.org/a",
        "https://localhost/a",
        "https://10.0.0.7/a",
        "https://user:pass@files.example.org/a",
        "https://bucket.example.com/doc.pdf?X-Amz-Signature=abc",
    ],
)
def test_an_address_that_is_not_public_or_carries_a_key_is_not_handed_on(url: str) -> None:
    assert links_in(json.dumps({"url": url})) == []

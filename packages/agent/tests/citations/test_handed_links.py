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


@pytest.mark.parametrize(
    "added", ["#secret", "&pvs=secret", "&utm_source=secret", "&ref=secret", "&source=secret", "?secret", "/secret"]
)
def test_nothing_can_be_added_to_a_link(added: str) -> None:
    assert shown(f"Siehe [hier]({PAGE}{added}).", PAGE) == "Siehe hier."


WITH_TAIL = "https://docs.example.org/d/1?tab=t.0&utm_source=share#kosten"


@pytest.mark.parametrize(
    ("handed_over", "written"),
    [
        ("https://x.example.org/a", "https://x.example.org/a/"),
        ("https://x.example.org/a/?b=1", "https://x.example.org/a?b=1"),
        ("https://x.example.org", "https://x.example.org/"),
        ("https://x.example.org/a", "HTTPS://X.Example.org/a"),
        ("HTTPS://X.Example.org/a", "https://x.example.org/a"),
        ("https://x.example.org/Pläne/EG%20neu.pdf", "https://x.example.org/Pl%C3%A4ne/EG%20neu.pdf"),
        ("https://x.example.org/Pl%C3%A4ne.pdf", "https://x.example.org/Pläne.pdf"),
        ("https://x.example.org/c?who=a%40example.org", "https://x.example.org/c?who=a@example.org"),
        ("https://x.example.org/a?b=1&c=2", "https://x.example.org/a?b=1&amp;c=2"),
        (WITH_TAIL, WITH_TAIL),
    ],
)
def test_the_reader_gets_the_address_as_the_service_gave_it_however_the_answer_spells_it(
    handed_over: str, written: str
) -> None:
    assert shown(f"Siehe [hier]({written}).", handed_over) == f"Siehe [hier]({handed_over})."
    assert shown(f"Siehe {written} dort", handed_over) == f"Siehe {handed_over} dort"


@pytest.mark.parametrize("left_off", ["#kosten", "&utm_source=share", "&utm_source=share#kosten"])
def test_an_answer_may_leave_off_the_place_in_a_page_and_who_shared_it(left_off: str) -> None:
    text = f"Siehe [hier]({WITH_TAIL.replace(left_off, '')})."
    assert shown(text, WITH_TAIL) == text


def test_each_place_in_one_page_keeps_its_own_link() -> None:
    first, second = f"{PAGE}#a", f"{PAGE}#b"
    text = f"[eins]({first}), [zwei]({second}), [Seite]({PAGE}), [drei]({PAGE}#c)"
    assert shown(text, first, second) == text.replace(f"[drei]({PAGE}#c)", "drei")


def test_an_address_in_quotation_marks_ends_before_them() -> None:
    for text in (f"Die Seite „{PAGE}“.", f"Die Seite »{PAGE}«", f"Page “{PAGE}” or ‘{PAGE}’"):
        assert links_in(text) == [PAGE]
        assert shown(text, PAGE) == text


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
        json.dumps({"text": json.dumps({"url": PAGE}).replace("/", "\\/")}),
    ],
)
def test_the_links_are_read_out_of_what_the_service_said(said: str) -> None:
    assert links_in(said) == [PAGE]


@pytest.mark.parametrize("rest", ['\n\n{"b": 1}', "\n\nTotal: 1", "…"])
def test_an_address_is_read_whole_out_of_json_that_does_not_stand_alone(rest: str) -> None:
    url = "https://x.example.org/a?b=1&c=2"
    assert links_in(json.dumps({"url": url}).replace("&", "\\u0026").replace("/", "\\/") + rest) == [url]


def test_an_address_out_of_markup_is_handed_on_as_an_address() -> None:
    assert links_in('<page url="https://x.example.org/a?b=1&amp;c=2">x</page>') == ["https://x.example.org/a?b=1&c=2"]


def test_an_address_the_cut_went_through_is_not_handed_on() -> None:
    assert shown("Siehe [hier](https://x.example.org/a/43).", *links_in("https://x.example.org/a/43…")) == "Siehe hier."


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


FILE = "https://office.example.org/app/projects/p1/files/server/Pl%C3%A4ne/S-101%20D.pdf?page=1"
KEPT = "https://office.example.org/app/projects/p1/files?doc=d1&page=3"


def shown_files(text: str, *urls: str) -> str:
    links = HandedLinks()
    links.add_files(urls)
    return sanitize_report(text, links).sanitized_report


@pytest.mark.parametrize(
    "written",
    [
        FILE,
        FILE.replace("page=1", "page=4"),
        FILE + "&highlight=Grenzmauer%20zu%20Gst.",
        KEPT + "&highlight=1%2C80%20m",
        FILE.removesuffix("?page=1"),
    ],
)
def test_a_file_that_was_read_is_opened_at_any_page_and_wording(written: str) -> None:
    assert shown_files(f"Laut [Plan D]({written}) gilt es.", FILE, KEPT) == f"Laut [Plan D]({written}) gilt es."


@pytest.mark.parametrize(
    "written",
    [
        FILE + "&data=secret",
        FILE.replace("page=1", "page=secret"),
        FILE + "&highlight=a&highlight=b",
        FILE + "&highlight=" + "a" * 301,
        FILE + "#secret",
        FILE.replace("S-101", "S-102"),
        FILE.replace("office.", "evil."),
        KEPT.replace("doc=d1", "doc=d2"),
    ],
)
def test_nothing_else_can_be_added_to_the_link_of_a_file(written: str) -> None:
    assert shown_files(f"Laut [Plan D]({written}) gilt es.", FILE, KEPT) == "Laut Plan D gilt es."

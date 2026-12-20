from __future__ import annotations

import pytest
from public_sources.engines import EngineError
from public_sources.engines.akn import Akn
from public_sources.engines.html_statute import HtmlStatute
from public_sources.engines.html_statute import anchor_for
from public_sources.engines.ris_xml import RisXml
from public_sources.source import get_source
from public_sources_testing import HTML_PAGE
from public_sources_testing import SOURCES_DIR

RPG = (SOURCES_DIR / "ch" / "fedlex" / "fixtures" / "rpg_20260701_de.xml").read_bytes()

_UK_STYLE = (
    b'<?xml version="1.0"?>'
    b'<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><meta><identification>'
    b'<FRBRWork><FRBRuri value="/akn/uk/act/2026/1"/></FRBRWork>'
    b'<FRBRExpression><FRBRuri value="/akn/uk/act/2026/1/eng@2026-03-01"/>'
    b'<FRBRdate date="2026-03-01" name="valid"/></FRBRExpression>'
    b"</identification></meta><preface><docTitle>Building Act 2026</docTitle></preface><body>"
    b'<section eId="sec_1"><num>1</num><heading>Meaning of building</heading>'
    b"<content><p>In this Act a building is any structure.</p></content></section>"
    b'<section eId="sec_2"><num>2</num><heading>Fire safety</heading>'
    b"<content><p>Every building has an escape route.</p></content></section>"
    b"</body></act></akomaNtoso>"
)


def test_akn_reads_fedlex_articles_with_their_eids_and_without_footnotes():
    document = Akn({"unit": "article", "language": "de", "version_date_name": "jolux:dateApplicability"}).document(RPG)
    assert document.title == "Bundesgesetz vom 22. Juni 1979 über die Raumplanung (Raumplanungsgesetz, RPG)"
    assert document.version == "2026-07-01"
    article = document.passage("art_16_b")
    assert article is not None
    assert (article.number, article.heading) == ("Art. 16b", "Benutzungsverbot und Beseitigung")
    assert article.text.startswith("1 Bauten und Anlagen, die nicht mehr zonenkonform verwendet werden")
    assert "Eingefügt durch" not in article.text and "AS 2000" not in article.text


def test_the_same_engine_reads_a_uk_style_act_by_configuration_alone():
    document = Akn({"unit": "section"}).document(_UK_STYLE)
    assert document.title == "Building Act 2026"
    assert document.uri == "/akn/uk/act/2026/1/eng@2026-03-01"
    assert document.version == "2026-03-01"
    assert [(p.anchor, p.heading) for p in document.passages] == [
        ("sec_1", "Meaning of building"),
        ("sec_2", "Fire safety"),
    ]
    assert document.passages[1].text == "Every building has an escape route."


def test_akn_refuses_what_is_not_akoma_ntoso():
    with pytest.raises(EngineError):
        Akn().document(b"<html><body>no</body></html>")
    with pytest.raises(EngineError):
        Akn().document(b"not xml")


def test_akn_does_not_resolve_external_entities():
    hostile = b"""<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>
<article eId="art_1"><num>1</num><content><p>&x;</p></content></article></body></act></akomaNtoso>"""
    document = Akn().document(hostile)
    assert "root:" not in document.passages[0].text


def test_html_statute_anchors_by_number_and_keeps_one_copy_of_each():
    engine = HtmlStatute(
        {
            "unit": "//div[@class='norm']",
            "number": ".//span[@class='nr']",
            "heading": ".//span[@class='title']",
            "drop": ["//nav"],
        }
    )
    document = engine.document(HTML_PAGE, url="https://law.example.org/bo.html")
    assert document.title == "Bauordnung (Beispiel)"
    assert [(p.anchor, p.number, p.heading) for p in document.passages] == [
        ("art_1", "Art. 1", "Anwendungsbereich"),
        ("art_6a", "Art. 6a", "Abstandsflächen"),
    ]
    assert document.passages[1].text == "(1) Vor den Außenwänden sind Abstandsflächen freizuhalten."


@pytest.mark.parametrize(
    ("number", "anchor"),
    [("§ 6a", "para_6a"), ("Art. 16b", "art_16b"), ("Artikel 3", "art_3"), ("Section 12", "sec_12"), ("Anlage", "")],
)
def test_anchor_for(number, anchor):
    assert anchor_for(number) == anchor


def test_ris_xml_reads_the_document_inside_content_without_the_screen_reader_twins():
    page = (SOURCES_DIR / "at" / "ris" / "fixtures" / "document_lwi40000066.html").read_bytes()
    document = RisXml({"content_selector": "#content", "drop_selectors": [".sr-only"]}).document(page)
    text = document.passages[0].text
    assert "Art. 3" in text and "Litera a" not in text and "Zum Inhalt" not in text and "Impressum" not in text


_VERSION_PAGE = (
    "<html><head><title>RIS - Bautechnikverordnung - Landesrecht konsolidiert Vorarlberg</title></head><body>"
    '<div class="paperw">'
    '<div class="contentBlock"><h1 class="Titel AlignJustify">Inkrafttretensdatum</h1><p>01.01.2022</p></div>'
    '<div class="contentBlock"><h1 class="Titel AlignJustify">Text</h1>'
    '<h2 class="UeberschrPara"><span class="Normal">§ 4*)</span><br/>OIB-Richtlinie 1</h2>'
    '<div class="Abs"><span class="Absatzzahl">(1)</span><span class="sr-only">Absatz eins,</span>'
    "<span>Den in <a href='#p3'>§ 3</a> festgelegten Anforderungen wird entsprochen.</span></div>"
    '<p class="SatznachNovao">*) Fassung <a href="#a">LGBl.Nr. 93/2016</a>, <a href="#b">67/2021</a></p></div>'
    '<div class="contentBlock"><h1 class="Titel AlignJustify">Im RIS seit</h1><p>24.11.2021</p></div>'
    '<div class="contentBlock"><h1 class="Titel AlignJustify">Dokumentnummer</h1><p>LVB40041874</p></div>'
    "</div></body></html>"
)


def test_ris_xml_reads_only_the_text_block_of_a_version_page_with_its_links_inline():
    engine = RisXml(get_source("at-ris").engine_config())
    _title, text = engine.text(_VERSION_PAGE)
    assert text.splitlines() == [
        "§ 4*)",
        "OIB-Richtlinie 1",
        "(1)",
        "Den in § 3 festgelegten Anforderungen wird entsprochen.",
        "*) Fassung LGBl.Nr. 93/2016, 67/2021",
    ]


def test_akn_eids_are_the_anchors_at_any_unit_the_record_names():
    document = Akn({"unit": "paragraph", "language": "de"}).document(RPG)
    anchors = [p.anchor for p in document.passages]
    assert "art_16_b/para_1" in anchors and "art_16_b/para_2" in anchors
    assert anchors.index("art_1/para_1") < anchors.index("art_16_b/para_1")
    assert len(anchors) == len(set(anchors)), "an eId is unique within the document"
    subsection = document.passage("art_16_b/para_2")
    assert subsection is not None and subsection.number == "2"
    assert subsection.text.startswith("Wurde die Bewilligung befristet")


@pytest.mark.parametrize(
    ("url", "instrument", "provision", "terms", "reference"),
    [
        ("https://www.ris.bka.gv.at/eli/lgbl/SA/2026/83/P1", "/eli/lgbl/sa/2026/83/", "1", "83/2026", ""),
        (
            "https://ris.bka.gv.at/eli/lgbl/SA/2026/83/P0/LSB40031524",
            "/eli/lgbl/sa/2026/83/",
            "",
            "83/2026",
            "LSB40031524",
        ),
        (
            "https://www.ris.bka.gv.at/eli/bgbl/1994/450/P1/NOR12108898",
            "/eli/bgbl/1994/450/",
            "1",
            "450/1994",
            "NOR12108898",
        ),
        ("https://www.ris.bka.gv.at/eli/bgbl/I/2005/34/P12a", "/eli/bgbl/i/2005/34/", "12a", "34/2005", ""),
    ],
)
def test_ris_xml_reads_an_eli_as_its_instrument_and_paragraph(url, instrument, provision, terms, reference):
    link = RisXml().provision_link(url)

    assert link is not None
    assert (link.instrument, link.provision, link.sign, link.terms, link.reference) == (
        instrument,
        provision,
        "§",
        terms,
        reference,
    )


def test_a_ris_link_that_is_no_eli_names_no_provision():
    engine = RisXml()

    assert (
        engine.provision_link("https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006")
        is None
    )
    assert engine.provision_link("LSB40031524") is None
    assert engine.provision_link("https://ris.bka.gv.at/eli/lgbl/WI/1930/11/A1/LWI40000064") is None
    assert engine.provision_link("https://www.ris.bka.gv.at/eli/bgbl/1951/265/A1P1/NOR12092881") is None

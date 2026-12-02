"""The words printed on plans and in room schedules that the readers recognise, German and English: data, not copy."""

from __future__ import annotations

import re

PRINTED_ROOM_WORDS: dict[str, tuple[str, ...]] = {
    "header_number": (r"\bnr\b", "nummer", r"\bno\b", "number", r"\bid\b", "raumnr"),
    "header_name": ("bezeichnung", "name", "nutzung", "funktion", "description", r"\buse\b", "zweck"),
    "header_area": (
        "flaeche",
        "area",
        r"\bm2\b",
        r"\bqm\b",
        r"\bnuf\b",
        r"\bnf\b",
        r"\bngf\b",
        r"\bnrf\b",
        r"\bbgf\b",
        r"\bsoll\b",
        r"\bist\b",
    ),
    "header_area_preferred": (r"\bnf\b", r"\bnuf\b", "nutz", r"\bist\b"),
    "header_finish": ("boden", "belag", "floor", "finish"),
    "header_bare_room": ("raum", "room", "raeume", "rooms"),
    "total_row": ("summe", "gesamt", "zwischensumme", "total", "subtotal"),
    "stamp_finish_label": (
        "bodenbelag",
        "fu(?:ß|ss)bodenbelag",
        "fu(?:ß|ss)boden",
        "boden",
        "belag",
        "fb",
        "floor",
    ),
    "stamp_finish_material": (
        "parkett",
        "fliesen?",
        "estrich",
        "linoleum",
        "teppich",
        "naturstein",
        "beton",
        "vinyl",
        "kautschuk",
        "terrazzo",
        "laminat",
        "dielen",
        "pvc",
        "feinsteinzeug",
        "steinzeug",
        "holz",
        "epoxid",
        "beschichtung",
        "nadelfilz",
        "stein",
        "carpet",
        "tiles?",
        "screed",
        "concrete",
        "wood",
    ),
    "stamp_measure_label": (
        "lh",
        "rh",
        "h",
        r"lichte\s+h[öo]he",
        "uk",
        "ok",
        "u",
        "umfang",
        "fbok",
        "rfb",
        "dh",
        "bh",
        "brh",
        "stb",
        "v",
        "vol",
        "perimeter",
        "height",
    ),
    "room_prefix": ("raum", "room", r"nr\.?", r"no\.?"),
}

ROOM_NAME_ABBREVIATIONS: dict[str, str] = {
    "abst": "abstellraum",
    "ar": "abstellraum",
    "th": "treppenhaus",
    "trh": "treppenhaus",
    "sz": "schlafzimmer",
    "wz": "wohnzimmer",
    "kz": "kinderzimmer",
    "hwr": "hauswirtschaftsraum",
    "har": "hausanschlussraum",
    "fl": "flur",
    "bespr": "besprechung",
    "tk": "teekueche",
    "wf": "windfang",
    "gard": "garderobe",
    "lager": "lagerraum",
    "techn": "technik",
}


def any_of(kind: str) -> str:
    return "|".join(PRINTED_ROOM_WORDS[kind])


def words_pattern(kind: str) -> re.Pattern[str]:
    return re.compile(any_of(kind))

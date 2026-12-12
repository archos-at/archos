from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image

from scripts.drawing_reading_eval import pictures
from scripts.drawing_reading_eval import source
from scripts.drawing_reading_eval import stored

NEEDS_LOOKING_FROM = source.number_constant(source.LOOK, "NEEDS_LOOKING_FROM")
KIND_FROM = source.number_constant(source.LOOK, "KIND_FROM")
VIEW_FROM = source.number_constant(source.LOOK, "VIEW_FROM")
STOREY_FROM = source.number_constant(source.LOOK, "STOREY_FROM")
PICTURE_KINDS = tuple(source.variant_array(source.LOOK, "PICTURE_KINDS"))
USABLE_TEXT_CHARS = int(source.number_constant(source.LOOK, "USABLE_TEXT_CHARS"))
JUDGEABLE_CHARS = int(source.number_constant(source.LOOK, "JUDGEABLE_CHARS"))
FEWEST_PIXELS_TO_TRANSCRIBE = int(source.number_constant(source.LOOK, "FEWEST_PIXELS_TO_TRANSCRIBE"))
LOOK_LONG_SIDE = int(source.number_constant(source.LOOK, "LOOK_LONG_SIDE"))
LOOK_JPEG_QUALITY = int(source.number_constant(source.LOOK, "LOOK_JPEG_QUALITY"))
TITLE_WORDS = int(source.number_constant(source.TITLE_BLOCK, "TITLE_WORDS"))
LONGEST_VALUE_CHARS = int(source.number_constant(source.TITLE_BLOCK, "LONGEST_VALUE_CHARS"))
VIEW_TITLE, SCALE, NOT_TO_SCALE, NUMBER_LABEL, FLOOR_PLAN, STOREY_LABEL, STOREY_TITLE, UPPER_STOREY, NAMED_STOREY = (
    source.regex_constant(source.TITLE_BLOCK, name)
    for name in (
        "VIEW_TITLE",
        "SCALE",
        "NOT_TO_SCALE",
        "NUMBER_LABEL",
        "FLOOR_PLAN",
        "STOREY_LABEL",
        "STOREY_TITLE",
        "UPPER_STOREY",
        "NAMED_STOREY",
    )
)
NUMBER_VALUE = source.regex_constant(source.TITLE_BLOCK, "NUMBER_VALUE")
STOREY_WORDS = source.storey_words()
UPPER_STOREYS = [storey for storey in source.enum_variants(source.LOOK, "Storey") if storey.startswith("upper_")]
TEXT_KINDS = ("text", "table", "form")
TABLE_RULE = re.compile(r"^[\s|:-]*$")


@dataclass(frozen=True)
class Ink:
    pictures: int
    largest_picture_long_side: int
    drawn: bool
    text_chars: int


@dataclass(frozen=True)
class Policy:
    looking_from: float = NEEDS_LOOKING_FROM
    picture_kinds: tuple[str, ...] = PICTURE_KINDS


@dataclass(frozen=True)
class Replayed:
    look: dict[str, Any]
    why: str
    looked: bool


def ink(document: Path, number: int) -> Ink:
    if not pictures.is_pdf(document):
        with Image.open(document) as picture:
            return Ink(1, max(picture.size), False, 0)
    import pypdfium2
    from pypdfium2 import raw

    with pictures.PDFIUM_IS_NOT_THREAD_SAFE:
        pdf = pypdfium2.PdfDocument(str(document))
        page = pdf[number - 1]
        left, bottom, right, top = page.get_bbox()
        shown: list[tuple[float, int]] = []
        for placed in page.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE], max_depth=8):
            x0, y0, x1, y1 = placed.get_bounds()
            width, height = min(x1, right) - max(x0, left), min(y1, top) - max(y0, bottom)
            if width > 0 and height > 0:
                shown.append((width * height, max(placed.get_px_size())))
        drawn = any(True for _ in page.get_objects(filter=[raw.FPDF_PAGEOBJ_PATH], max_depth=8))
        text = page.get_textpage().get_text_range()
        pdf.close()
    largest = max(shown, default=(0.0, 0))[1]
    return Ink(len(shown), largest, drawn, sum(not char.isspace() for char in text))


def _cells(line: str) -> list[str]:
    if not line.lstrip().startswith("|"):
        return [line]
    if TABLE_RULE.match(line):
        return []
    return [cell for cell in line.strip().strip("|").split("|")]


def printed_lines(own: str) -> list[str]:
    return [cell for line in own.splitlines() for cell in _cells(line)]


def _clean(text: str) -> str:
    return " ".join(text.split()).strip(" :;,")


def figures(own: str) -> list[str]:
    return [cleaned for line in printed_lines(own) if (cleaned := _clean(line))]


def labelled(found: list[str], label: re.Pattern[str], accept: Callable[[str], str | None]) -> str | None:
    for at, figure in enumerate(found):
        if len(figure) > LONGEST_VALUE_CHARS:
            continue
        matched = label.search(figure)
        if matched is None:
            continue
        behind = figure[matched.end() :]
        value = accept(behind)
        if value is not None:
            return value
        if _clean(behind):
            return None
        return accept(found[at + 1]) if at + 1 < len(found) else None
    return None


def _sheet_number(text: str) -> str | None:
    word = (_clean(text).split(" ") or [""])[0]
    return word if word and NUMBER_VALUE.search(word) and any(char.isdigit() for char in word) else None


def _is_title(line: str) -> bool:
    return bool(line) and len(line.split()) <= TITLE_WORDS and not line.endswith((".", ",", ";"))


def names_a_drawing(own: str) -> bool:
    titles = [line.strip() for line in printed_lines(own) if _is_title(line.strip())]
    titled = any(VIEW_TITLE.search(line) for line in titles)
    scaled = any(SCALE.search(line) or NOT_TO_SCALE.search(line) for line in titles)
    return (titled and scaled) or labelled(figures(own), NUMBER_LABEL, _sheet_number) is not None


def _storeys_in(text: str) -> list[str]:
    upper = [
        UPPER_STOREYS[int(found.group(1)) - 1]
        for found in UPPER_STOREY.finditer(text)
        if 1 <= int(found.group(1)) <= len(UPPER_STOREYS)
    ]
    rest = UPPER_STOREY.sub(" ", text)
    worded = [
        STOREY_WORDS.get(" ".join(found.group(1).split()).lower().replace("ß", "ss"))
        for found in NAMED_STOREY.finditer(rest)
    ]
    named: list[str] = []
    for storey in [*upper, *worded]:
        if storey is not None and storey not in named:
            named.append(storey)
    return named


def _only(storeys: list[str]) -> str | None:
    return storeys[0] if storeys and all(storey == storeys[0] for storey in storeys) else None


def storey_named(own: str) -> str | None:
    found = figures(own)
    field = labelled(found, STOREY_LABEL, lambda text: text if _only(_storeys_in(text)) else None)
    if field is not None:
        return _only(_storeys_in(field))
    for pattern in (FLOOR_PLAN, STOREY_TITLE):
        titled = _only([storey for figure in found if pattern.search(figure) for storey in _storeys_in(figure)])
        if titled is not None:
            return titled
    return None


def _usable(own: str, garbled: bool) -> bool:
    return sum(not char.isspace() for char in own) >= USABLE_TEXT_CHARS and not garbled


def lettering_read(own: str, garbled: bool, held: Ink) -> str:
    if garbled:
        return "transcribe"
    if _usable(own, garbled) or held.pictures == 0:
        return "none"
    return "transcribe" if held.largest_picture_long_side >= FEWEST_PIXELS_TO_TRANSCRIBE else "describe"


def _chosen(answers: dict[str, Any], question: str, at_least: float) -> str | None:
    answer = answers.get(question) or {}
    choice = answer.get("choice")
    share = (answer.get("probabilities") or {}).get(choice)
    if choice is None or share is None or share < at_least or choice == "none":
        return None
    return choice


def decided(answers: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": _chosen(answers, "kind", KIND_FROM),
        "view": _chosen(answers, "view", VIEW_FROM),
        "storey": _chosen(answers, "storey", STOREY_FROM),
        "needs_looking": float((answers.get("look") or {}).get("noul") or 0.0),
    }


def judged(seen: dict[str, Any], own: str, garbled: bool, held: Ink, upload: bool, policy: Policy) -> dict[str, Any]:
    kind, view, needs = seen["kind"], seen["view"], seen["needs_looking"]
    storey = (storey_named(own) or seen["storey"]) if view == "floor_plan" else None
    if kind in policy.picture_kinds or needs >= policy.looking_from:
        reading = "describe"
    elif kind in TEXT_KINDS:
        reading = lettering_read(own, garbled, held)
    else:
        reading = "none"
    if upload and reading == "none":
        reading = "describe"
    return {
        "kind": kind,
        "view": view,
        "storey": storey,
        "needs_looking": needs,
        "settled_by": "model",
        "reading": reading,
    }


def replay(
    row: dict[str, Any] | None, document: Path, number: int, ask_look: Callable[[bytes], dict[str, Any]], policy: Policy
) -> Replayed:
    before = ((row or {}).get("read") or {}).get("look") or {}
    own = stored.own_text(row) if row else ""
    held = ink(document, number)
    upload = not pictures.is_pdf(document)
    garbled = before.get("reading") == "transcribe" and held.text_chars >= JUDGEABLE_CHARS
    if before.get("settled_by") == "model":
        seen = {key: before.get(key) for key in ("kind", "view", "storey")} | {
            "needs_looking": float(before.get("needs_looking") or 0.0)
        }
        return Replayed(judged(seen, own, garbled, held, upload, policy), "Look, stored answer", False)
    sparse = held.drawn and names_a_drawing(own)
    if held.pictures == 0 and not sparse:
        return Replayed(before, "settled by rule", False)
    why = "the reader counts its pictures" if held.pictures else "its text names a drawing"
    jpeg = pictures.page_jpeg(document, number, LOOK_LONG_SIDE, LOOK_JPEG_QUALITY)
    seen = decided(ask_look(jpeg))
    return Replayed(judged(seen, own, garbled, held, upload, policy), f"Look, asked: {why}", True)


def unread(look: dict[str, Any], policy: Policy) -> str | None:
    if not look:
        return "no stored page"
    if (look.get("reading") or "none") != "none":
        return None
    if look.get("settled_by") == "rule":
        return f"settled by rule as {look.get('kind')}"
    return (
        f"Look: reading none, needs_looking {float(look.get('needs_looking') or 0.0):.2f} (from {policy.looking_from})"
    )

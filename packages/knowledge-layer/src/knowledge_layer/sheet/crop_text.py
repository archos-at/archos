from __future__ import annotations

from dataclasses import dataclass

from agent.common.files_contract import PageWord
from agent.common.files_contract import PageWords
from knowledge_layer.sheet.reader import MM_PER_POINT
from knowledge_layer.sheet.reader import sheet_format

MAX_FIGURES = 60
MAX_CHARACTERS = 2400


@dataclass(frozen=True)
class CropText:
    head: str
    lines: tuple[str, ...] = ()


def _bounded(words: list[PageWord]) -> list[PageWord]:
    if len(words) <= MAX_FIGURES and sum(len(word.text) for word in words) <= MAX_CHARACTERS:
        return words
    kept: list[int] = []
    spent = 0
    for at in sorted(range(len(words)), key=lambda at: -words[at].size):
        if len(kept) == MAX_FIGURES:
            break
        if spent + len(words[at].text) > MAX_CHARACTERS:
            continue
        kept.append(at)
        spent += len(words[at].text)
    return [words[at] for at in sorted(kept)]


def sheet_line(read: PageWords) -> str:
    width_mm, height_mm = (side * read.unit * MM_PER_POINT for side in (read.width, read.height))
    named = sheet_format(width_mm, height_mm)
    return f"The sheet is {width_mm:.0f} x {height_mm:.0f} mm{f' ({named})' if named else ''} as shown."


def _line(word: PageWord, read: PageWords) -> str:
    angle = -word.turn % 360
    turned = f" | {angle}°" if angle else ""
    return f"{word.text} | x={word.x / read.width:.3f} y={word.y / read.height:.3f}{turned}"


def _in_reading_order(words: list[PageWord]) -> list[PageWord]:
    return sorted(words, key=lambda word: (round(word.y / 4.0), word.x))


def printed_text(read: PageWords, *, boxed: bool) -> CropText:
    where = "inside this box" if boxed else "on this page"
    if not read.printed:
        return CropText(
            f"{sheet_line(read)} This page has no text layer: nothing printed on it can be read as text, only "
            "seen in the image."
        )
    inside = _in_reading_order(read.words)
    if not inside:
        return CropText(f"{sheet_line(read)} No printed text has its centre {where}.")
    shown = _bounded(inside)
    cut = (
        f" {len(shown)} of {len(inside)} are listed, the largest text first; look at a smaller region for the rest."
        if len(shown) < len(inside)
        else ""
    )
    head = (
        f"{sheet_line(read)} Printed text {where}, read from the file's text layer and not from the image "
        "(each line: the text as printed | its centre as shares of the page | its direction when not left to "
        "right). A raised final digit is written as a superscript. Text cut by the box edge is left out. "
        f"Quote a printed figure from this list, not from the image.{cut}"
    )
    return CropText(head, tuple(_line(word, read) for word in shown))

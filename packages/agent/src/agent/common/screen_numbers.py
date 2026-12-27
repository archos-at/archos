from __future__ import annotations

import math
import re
import string
from bisect import bisect_left
from bisect import bisect_right
from collections.abc import Iterator

from agent.common.card_numbers import CARD_CONTEXT_WORDS
from agent.common.card_numbers import CARD_PAGE_LABELS
from agent.common.card_numbers import cards_in
from agent.common.card_numbers import context_window
from agent.common.card_numbers import has_word
from agent.common.card_numbers import mask_card
from agent.common.card_numbers import wrapped_card_layout
from agent.common.de_numbers import TAX_ID_LABELS
from agent.common.de_numbers import de_svnr_at
from agent.common.de_numbers import de_tax_id_at
from agent.common.de_numbers import mask_de_svnr
from agent.common.de_numbers import mask_de_tax_id
from agent.common.screen_chars import _HORIZONTAL_SPACE
from agent.common.screen_chars import _LINE_BREAKS
from agent.common.screen_chars import WHITESPACE
from agent.common.screen_chars import _digit_at
from agent.common.screen_chars import _digit_touches
from agent.common.screen_chars import _digits_at
from agent.common.screen_chars import _is_letter
from agent.common.screen_chars import _skip_separator
from agent.common.screen_reading import _BREAK_HYPHENS
from agent.common.screen_reading import _Reading
from agent.common.screen_reading import fold
from agent.common.screen_spans import Span
from agent.common.svnr_numbers import SVNR_LABELS
from agent.common.svnr_numbers import mask_at_svnr
from agent.common.svnr_numbers import printed_as_svnr
from agent.common.svnr_numbers import valid_at_svnr

MASK = "••••"

IBAN_REGISTRY: dict[str, str] = {
    "AD": "4!n4!n12!c", "AE": "3!n16!n", "AL": "8!n16!c", "AO": "21!n", "AT": "5!n11!n",
    "AX": "3!n11!n", "AZ": "4!a20!c", "BA": "3!n3!n8!n2!n", "BE": "3!n7!n2!n", "BF": "2!c22!n",
    "BG": "4!a4!n2!n8!c", "BH": "4!a14!c", "BI": "5!n5!n11!n2!n", "BJ": "2!c22!n", "BL": "5!n5!n11!c2!n",
    "BR": "8!n5!n10!n1!a1!c", "BY": "4!c4!n16!c", "CF": "23!n", "CG": "23!n", "CH": "5!n12!c",
    "CI": "2!c22!n", "CM": "23!n", "CR": "4!n14!n", "CV": "21!n", "CY": "3!n5!n16!c",
    "CZ": "4!n16!n", "DE": "8!n10!n", "DJ": "5!n5!n11!n2!n", "DK": "4!n9!n1!n", "DO": "4!c20!n",
    "DZ": "22!n", "EE": "2!n14!n", "EG": "4!n4!n17!n", "ES": "4!n4!n1!n1!n10!n", "FI": "3!n11!n",
    "FK": "2!a12!n", "FO": "4!n9!n1!n", "FR": "5!n5!n11!c2!n", "GA": "23!n", "GB": "4!a6!n8!n",
    "GE": "2!a16!n", "GF": "5!n5!n11!c2!n", "GG": "4!a6!n8!n", "GI": "4!a15!c", "GL": "4!n9!n1!n",
    "GP": "5!n5!n11!c2!n", "GQ": "23!n", "GR": "3!n4!n16!c", "GT": "4!c20!c", "GW": "2!c19!n",
    "HN": "4!a20!n", "HR": "7!n10!n", "HU": "3!n4!n1!n15!n1!n", "IE": "4!a6!n8!n", "IL": "3!n3!n13!n",
    "IM": "4!a6!n8!n", "IQ": "4!a3!n12!n", "IR": "22!n", "IS": "4!n2!n6!n10!n", "IT": "1!a5!n5!n12!c",
    "JE": "4!a6!n8!n", "JO": "4!a4!n18!c", "KM": "23!n", "KW": "4!a22!c", "KZ": "3!n13!c",
    "LB": "4!n20!c", "LC": "4!a24!c", "LI": "5!n12!c", "LT": "5!n11!n", "LU": "3!n13!c",
    "LV": "4!a13!c", "LY": "3!n3!n15!n", "MA": "24!n", "MC": "5!n5!n11!c2!n", "MD": "2!c18!c",
    "ME": "3!n13!n2!n", "MF": "5!n5!n11!c2!n", "MG": "23!n", "MK": "3!n10!c2!n", "ML": "2!c22!n",
    "MN": "4!n12!n", "MQ": "5!n5!n11!c2!n", "MR": "5!n5!n11!n2!n", "MT": "4!a5!n18!c", "MU": "4!a2!n2!n12!n3!n3!a",
    "MZ": "21!n", "NC": "5!n5!n11!c2!n", "NE": "2!c22!n", "NI": "4!a20!n", "NL": "4!a10!n",
    "NO": "4!n6!n1!n", "OM": "3!n16!c", "PF": "5!n5!n11!c2!n", "PK": "4!a16!c", "PL": "8!n16!n",
    "PM": "5!n5!n11!c2!n", "PS": "4!a21!c", "PT": "4!n4!n11!n2!n", "QA": "4!a21!c", "RE": "5!n5!n11!c2!n",
    "RO": "4!a16!c", "RS": "3!n13!n2!n", "RU": "9!n5!n15!c", "SA": "2!n18!c", "SC": "4!a2!n2!n16!n3!a",
    "SD": "2!n12!n", "SE": "3!n16!n1!n", "SI": "5!n8!n2!n", "SK": "4!n6!n10!n", "SM": "1!a5!n5!n12!c",
    "SN": "2!c22!n", "SO": "4!n3!n12!n", "ST": "4!n4!n11!n2!n", "SV": "4!a20!n", "TD": "23!n",
    "TF": "5!n5!n11!c2!n", "TG": "2!c22!n", "TL": "3!n14!n2!n", "TN": "2!n3!n13!n2!n", "TR": "5!n1!n16!c",
    "UA": "6!n19!c", "VA": "3!n15!n", "VG": "4!a16!n", "WF": "5!n5!n11!c2!n", "XK": "4!n10!n2!n",
    "YE": "4!a4!n18!c", "YT": "5!n5!n11!c2!n",
}  # fmt: skip

_BBAN_PART = re.compile(r"(\d+)!([nac])")
_IBAN_SHAPES = {
    country: "nn" + "".join(kind * int(count) for count, kind in _BBAN_PART.findall(bban))
    for country, bban in IBAN_REGISTRY.items()
}
_IBAN_KINDS = {"n": string.digits, "a": string.ascii_uppercase, "c": string.digits + string.ascii_uppercase}
_IBAN_MARKS = "-."
_IBAN_START = re.compile(r"(?<!\d)[A-Za-z](?=[A-Za-z])")
_IBAN_AT = re.compile(r"[A-Za-z](?=[A-Za-z])")
_SVNR_START = re.compile(r"(?<!\d)\d")
_SVNR_AT = re.compile(r"\d")
_SVNR_MARKS = "-./"
_CARD_SPACE = "".join(char for char in _HORIZONTAL_SPACE if char != "\t")
_CARD_RUN = re.compile(rf"\d(?:(?:[{_CARD_SPACE}]+|[-.])?\d)*")
_WRAPPED_CARD_RUN = re.compile(
    rf"\d(?:(?:[{_CARD_SPACE}]+|[-.]|[{_CARD_SPACE}]*(?:\r\n|[{_LINE_BREAKS}])[{_CARD_SPACE}]*)?\d)*"
)
_DIGIT_GROUP = re.compile(r"\d+")


def valid_iban(compact: str) -> bool:
    shape = _IBAN_SHAPES.get(compact[:2])
    if shape is None or len(compact) != len(shape) + 2:
        return False
    if not all(char in _IBAN_KINDS[kind] for char, kind in zip(compact[2:], shape, strict=True)):
        return False
    rearranged = compact[4:] + compact[:4]
    digits = "".join(str(int(char, 36)) for char in rearranged)
    return int(digits) % 97 == 1


def _iban_at(text: str, start: int, soft: frozenset[int], wraps: frozenset[int]) -> tuple[str, int] | None:
    return _iban_in_groups(text, start, soft, wraps, 4) or _iban_in_groups(text, start, soft, wraps, 2)


def _iban_in_groups(
    text: str, start: int, soft: frozenset[int], wraps: frozenset[int], width: int
) -> tuple[str, int] | None:
    country = text[start : start + 2].upper()
    shape = _IBAN_SHAPES.get(country)
    if shape is None:
        return None
    chars = [country]
    joints: dict[int, str | None] = {}
    index = start + 2
    for position, kind in enumerate(shape, start=2):
        if position == 2 or position % width == 0:
            joints[position], index = _joint(text, index, wraps)
        char = _iban_char(text, index, kind)
        if char is None:
            return None
        chars.append(char)
        index += 1
    compact = "".join(chars)
    if not _grouped(joints, width) or _runs_on(text, index, soft) or not valid_iban(compact):
        return None
    return compact, index


def _joint(text: str, index: int, wraps: frozenset[int]) -> tuple[str | None, int]:
    if index in wraps:
        kept_hyphen = index < len(text) and text[index] in _BREAK_HYPHENS
        return None, index + 1 if kept_hyphen else index
    after = _skip_separator(text, index, _IBAN_MARKS)
    if after == index:
        return "", index
    return (" " if text[index] in WHITESPACE else text[index]), after


def _grouped(joints: dict[int, str | None], width: int) -> bool:
    groups = {joint for position, joint in joints.items() if position % width == 0 and joint is not None}
    if not groups:
        return True
    return len(groups) == 1 and joints[2] in (None, "", *groups)


def _iban_char(text: str, index: int, kind: str) -> str | None:
    char = _digit_at(text, index)
    if char is None and index < len(text) and text[index].isascii() and text[index].isalpha():
        char = text[index].upper()
    return char if char is not None and char in _IBAN_KINDS[kind] else None


def _runs_on(text: str, end: int, soft: frozenset[int]) -> bool:
    in_a_word = end < len(text) and _is_letter(text[end - 1]) and _is_letter(text[end])
    return in_a_word or _digit_touches(text, end, soft)


def mask_iban(compact: str) -> str:
    hidden = math.ceil(max(len(compact) - 8, 0) / 4)
    return " ".join([compact[:4], *([MASK] * hidden), compact[-4:]])


def _svnr_at(text: str, start: int, soft: frozenset[int]) -> tuple[str, int] | None:
    day_at = _skip_separator(text, start + 4, _SVNR_MARKS)
    month_at = _skip_separator(text, day_at + 2, _SVNR_MARKS)
    split = month_at != day_at + 2
    year_at = _skip_separator(text, month_at + 2, _SVNR_MARKS) if split else month_at + 2
    end = year_at + 2
    parts = [_digits_at(text, start, 4), _digits_at(text, day_at, 2), _digits_at(text, month_at, 2)]
    parts.append(_digits_at(text, year_at, 2))
    if (split and year_at == month_at + 2) or any(part is None for part in parts) or _digit_touches(text, end, soft):
        return None
    digits = "".join(part or "" for part in parts)
    separators = (_separator_kind(text, day_at + 2, month_at), _separator_kind(text, month_at + 2, year_at))
    time_follows = text[end : end + 1] == ":" and _digit_at(text, end + 1) is not None
    unbroken = day_at == start + 4 and not split
    if not valid_at_svnr(digits) or not printed_as_svnr(separators, time_follows):
        return None
    return None if unbroken and not _page_says(text, SVNR_LABELS) else (digits, end)


def _separator_kind(text: str, start: int, end: int) -> str:
    return "" if start == end else (" " if text[start] in WHITESPACE else text[start])


def _page_says(text: str, labels: tuple[str, ...]) -> bool:
    return has_word(fold(text), labels, _is_letter)


def _digit_groups(run: str) -> list[tuple[str, int, int]]:
    return [(_digits_at(run, m.start(), len(m.group())) or "", m.start(), m.end()) for m in _DIGIT_GROUP.finditer(run)]


def _cut_runs(run: str, cuts: list[int]) -> Iterator[list[tuple[str, int, int]]]:
    bounds = [0, *cuts, len(run)]
    for a, b in zip(bounds, bounds[1:], strict=False):
        yield [(digits, start + a, end + a) for digits, start, end in _digit_groups(run[a:b])]


def _starts(text: str, soft: frozenset[int], start: re.Pattern[str], at: re.Pattern[str]) -> list[int]:
    found = [match.start() for match in start.finditer(text)]
    extra = [i for i in soft if 0 < i < len(text) and _digit_at(text, i - 1) is not None and at.match(text, i)]
    return sorted({*found, *extra}) if extra else found


def _iban_spans(reading: _Reading) -> Iterator[Span]:
    text, soft = reading.text, reading.soft
    resume = 0
    for start in _starts(text, soft, _IBAN_START, _IBAN_AT):
        if start < resume:
            continue
        found = _iban_at(text, start, soft, reading.wraps)
        if found is not None:
            compact, resume = found
            yield Span("iban", start, resume, sample=mask_iban(compact))


def _svnr_spans(reading: _Reading) -> Iterator[Span]:
    text, soft = reading.text, reading.soft
    resume = 0
    for start in _starts(text, soft, _SVNR_START, _SVNR_AT):
        if start < resume:
            continue
        found = _svnr_at(text, start, soft)
        if found is not None:
            digits, resume = found
            yield Span("at_svnr", start, resume, sample=mask_at_svnr(digits))


def _card_spans(reading: _Reading) -> Iterator[Span]:
    text, soft = reading.text, reading.soft
    found = sorted(_unwrapped_cards(text, soft), key=lambda card: card[1])
    found += [card for card in _wrapped_cards(text) if not _overlaps_card(card, found)]
    for digits, start, end in sorted(found, key=lambda card: card[1]):
        yield Span("credit_card", start, end, sample=mask_card(digits))


def _unwrapped_cards(text: str, soft: frozenset[int]) -> Iterator[tuple[str, int, int]]:
    cuts = sorted(soft)
    for match in _CARD_RUN.finditer(text):
        run = match.group(0)
        within = cuts[bisect_right(cuts, match.start()) : bisect_left(cuts, match.end())]
        inside = [cut - match.start() for cut in within]
        found = list(_cards_said(text, match.start(), _digit_groups(run)))
        if inside:
            joined = list(found)
            found += [
                card
                for groups in _cut_runs(run, inside)
                for card in _cards_said(text, match.start(), groups)
                if not _overlaps_card(card, joined)
            ]
        for digits, start, end in found:
            yield digits, match.start() + start, match.start() + end


def _cards_said(text: str, offset: int, groups: list[tuple[str, int, int]]) -> Iterator[tuple[str, int, int]]:
    for digits, start, end, unbroken in cards_in(groups):
        if not unbroken or _has_card_context(text, offset + start, offset + end):
            yield digits, start, end


def _has_card_context(text: str, start: int, end: int) -> bool:
    begin, stop = context_window(text, start, end, _is_letter)
    near = fold(text[begin:stop])
    return has_word(near, CARD_CONTEXT_WORDS, _is_letter) or _page_says(text, CARD_PAGE_LABELS)


def _wrapped_cards(text: str) -> Iterator[tuple[str, int, int]]:
    for match in _WRAPPED_CARD_RUN.finditer(text):
        yield from _cards_across_lines(match)


def _cards_across_lines(match: re.Match[str]) -> Iterator[tuple[str, int, int]]:
    run = match.group(0)
    if not any(char in _LINE_BREAKS for char in run):
        return
    for digits, start, end, _ in cards_in(_digit_groups(run), wrapped_card_layout):
        if any(char in _LINE_BREAKS for char in run[start:end]):
            yield digits, match.start() + start, match.start() + end


def _overlaps_card(card: tuple[str, int, int], others: list[tuple[str, int, int]]) -> bool:
    return any(card[1] < end and start < card[2] for _, start, end in others)


def _de_svnr_spans(reading: _Reading) -> Iterator[Span]:
    text, soft = reading.text, reading.soft
    resume = 0
    for start in _starts(text, soft, _SVNR_START, _SVNR_AT):
        if start < resume:
            continue
        found = de_svnr_at(text, start, soft)
        if found is not None:
            compact, resume = found
            yield Span("de_svnr", start, resume, sample=mask_de_svnr(compact))


def _de_tax_id_spans(reading: _Reading) -> Iterator[Span]:
    text, soft = reading.text, reading.soft
    if not _page_says(text, TAX_ID_LABELS):
        return
    resume = 0
    for start in _starts(text, soft, _SVNR_START, _SVNR_AT):
        if start < resume:
            continue
        found = de_tax_id_at(text, start, soft)
        if found is not None:
            digits, resume = found
            yield Span("de_tax_id", start, resume, sample=mask_de_tax_id(digits))


_DETECTOR_SPANS = {
    "iban": _iban_spans,
    "at_svnr": _svnr_spans,
    "credit_card": _card_spans,
    "de_svnr": _de_svnr_spans,
    "de_tax_id": _de_tax_id_spans,
}

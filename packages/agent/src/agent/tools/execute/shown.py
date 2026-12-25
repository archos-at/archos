from __future__ import annotations

import json
import re
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import islice
from typing import Any

MAX_VALUE_BACK = 24_000

MAX_WHOLE_BACK = 28_000

MAX_LOG_BACK = 8_000

LEAST_SHARED = 6_000

LEAST_OF_A_TEXT = 400

SHORTEST_ANSWER_FOUND = 80

FILE_GAP = "\n\n"

Keep = Callable[[str], Awaitable[str | None]]


@dataclass(frozen=True)
class CallAnswer:
    call: str
    text: str
    whole: bool = False


@dataclass(frozen=True)
class _Piece:
    text: str
    whole: bool


def fair_shares(sizes: Sequence[int], budget: int) -> list[int]:
    shares = [0] * len(sizes)
    left = max(budget, 0)
    for given, index in enumerate(sorted(range(len(sizes)), key=sizes.__getitem__)):
        shares[index] = min(sizes[index], left // (len(sizes) - given))
        left -= shares[index]
    return shares


def _json(value: Any, **layout: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str, **layout)


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for part in value.values():
            yield from _strings(part)
    elif isinstance(value, list):
        for part in value:
            yield from _strings(part)


def _with_strings(value: Any, shown: Iterator[str]) -> Any:
    if isinstance(value, str):
        return next(shown)
    if isinstance(value, dict):
        return {key: _with_strings(part, shown) for key, part in value.items()}
    if isinstance(value, list):
        return [_with_strings(part, shown) for part in value]
    return value


def _pieces(text: str, answers: Sequence[CallAnswer]) -> list[_Piece]:
    whole = {answer.text for answer in answers if answer.whole}
    known = {answer.text for answer in answers if len(answer.text) >= SHORTEST_ANSWER_FOUND} | whole - {""}
    if not known:
        return [_Piece(text, False)]
    pattern = "|".join(re.escape(answer) for answer in sorted(known, key=len, reverse=True))
    return [_Piece(part, part in whole) for part in re.split(f"({pattern})", text) if part]


def _line_end(text: str, share: int) -> int:
    for boundary in ("\n", " "):
        end = text.rfind(boundary, share // 2, share)
        if end > 0:
            return end
    return share


def _shares(pieces: Sequence[_Piece], budget: int) -> list[int]:
    shares = [0] * len(pieces)
    left = MAX_WHOLE_BACK
    for index, piece in enumerate(pieces):
        if piece.whole and len(piece.text) <= left:
            shares[index] = len(piece.text)
            left -= shares[index]
    cuttable = [index for index, piece in enumerate(pieces) if not piece.whole]
    room = max(budget - sum(shares), LEAST_SHARED)
    for index, share in zip(cuttable, fair_shares([len(pieces[i].text) for i in cuttable], room), strict=True):
        shares[index] = share
    return shares


def _shown_pieces(pieces: Sequence[_Piece], shares: Sequence[int], *, filed: bool) -> Iterator[str]:
    lines_before = 0
    for piece, share in zip(pieces, shares, strict=True):
        text, total = piece.text, len(piece.text)
        if share == total:
            yield text
            continue
        end = 0 if piece.whole else _line_end(text, share)
        offset = lines_before + text.count("\n", 0, end) + (end > 0 and text[end] == "\n")
        lines_before += text.count("\n") + FILE_GAP.count("\n")
        rest = f"; the rest from offset {offset}" if filed else ""
        yield f"{text[:end]}\n[cut: {end} of {total} characters shown{rest}]"


def _shredded(pieces: Sequence[_Piece], shares: Sequence[int]) -> bool:
    if any(piece.whole for piece in pieces):
        return False
    return any(share < min(len(piece.text), LEAST_OF_A_TEXT) for piece, share in zip(pieces, shares, strict=True))


NOT_KEPT = "Return the cut text alone in the next run to read it whole."


async def _cut_as_one(value: Any, dumped: str, keep: Keep) -> str:
    path = await keep(_json(value, indent=1))
    rest = f'read_file file_path="{path}" has all of it.' if path else "Return fewer rows or fields per run."
    end = _line_end(dumped, MAX_VALUE_BACK)
    return f"{dumped[:end]}\nvalue cut: {end} of {len(dumped)} characters shown. {rest}"


async def shown_value(value: Any, answers: Sequence[CallAnswer], keep: Keep) -> str:
    dumped = _json(value)
    if len(dumped) <= MAX_VALUE_BACK:
        return dumped
    strings = [_pieces(text, answers) for text in _strings(value)]
    pieces = [piece for parts in strings for piece in parts]
    around_the_texts = len(dumped) - sum(len(piece.text) for piece in pieces)
    shares = _shares(pieces, MAX_VALUE_BACK - around_the_texts)
    if around_the_texts > MAX_VALUE_BACK // 2 or _shredded(pieces, shares):
        return await _cut_as_one(value, dumped, keep)
    cut = [piece.text for piece, share in zip(pieces, shares, strict=True) if share < len(piece.text)]
    if not cut:
        return dumped
    path = await keep(FILE_GAP.join(cut))
    shown = _shown_pieces(pieces, shares, filed=path is not None)
    texts = ("".join(islice(shown, len(parts))) for parts in strings)
    printed = _json(_with_strings(value, texts))
    rest = f'read_file file_path="{path}" with the offset a cut names reads on.' if path else NOT_KEPT
    return f"{printed}\nvalue cut in {len(cut)} text(s), where it says so. {rest}"


def shown_log(text: str) -> str:
    if len(text) <= MAX_LOG_BACK:
        return text
    end = _line_end(text, MAX_LOG_BACK)
    return f"{text[:end]}\n[cut: {end} of {len(text)} characters shown; return what you need instead of logging it]"

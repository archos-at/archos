from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher

from agent.common.quoted_lines import named

from .outline import OutlineEntry
from .outline import _clause_number

_LETTERS_RE = re.compile(r"[\W_]+")

_TOKEN_RE = re.compile(r"\w+|[^\w\s]")

_LINE_BREAK_HYPHEN_RE = re.compile(r"(\w)-[ \t]*\n\s*(?=[a-zäöüß])")

_SPACE_BEFORE_RE = re.compile(r" ([,.;:!?)“”])")

_SPACE_AFTER_RE = re.compile(r"([„(]) ")

_MAX_HUNKS = 2

_MAX_HUNK_TOKENS = 60

_MAX_QUOTED_WORDS = 12


def folded(text: str) -> str:
    return _LETTERS_RE.sub("", text.casefold())


@dataclass(frozen=True)
class OutlineChanges:
    new: tuple[OutlineEntry, ...] = ()
    gone: tuple[OutlineEntry, ...] = ()
    moved: tuple[tuple[OutlineEntry, OutlineEntry], ...] = ()
    renamed: tuple[tuple[OutlineEntry, OutlineEntry], ...] = ()

    @property
    def none(self) -> bool:
        return not (self.new or self.gone or self.moved or self.renamed)


def _by_title(entries: Sequence[OutlineEntry]) -> dict[str, list[OutlineEntry]]:
    titled: dict[str, list[OutlineEntry]] = {}
    for entry in entries:
        if entry.headed and entry.title:
            titled.setdefault(folded(entry.title), []).append(entry)
    return titled


def _paired(
    mine: Sequence[OutlineEntry], theirs: Sequence[OutlineEntry]
) -> tuple[list[OutlineEntry], list[OutlineEntry], list[tuple[OutlineEntry, OutlineEntry]]]:
    rest_mine = [entry for entry in mine if entry.clause_id not in {other.clause_id for other in theirs}]
    rest_theirs = [entry for entry in theirs if entry.clause_id not in {own.clause_id for own in mine}]
    moved = list(zip(rest_theirs, rest_mine, strict=False))
    return rest_mine[len(moved) :], rest_theirs[len(moved) :], moved


def _in_order(entries: Sequence[OutlineEntry]) -> tuple[OutlineEntry, ...]:
    return tuple(sorted(entries, key=lambda entry: _clause_number(entry.clause_id)))


def _unheaded(entries: Sequence[OutlineEntry], against: Sequence[OutlineEntry]) -> list[OutlineEntry]:
    numbers = {entry.clause_id for entry in against}
    return [entry for entry in entries if not entry.headed and entry.clause_id not in numbers]


def outline_changes(
    mine: Sequence[OutlineEntry], theirs: Sequence[OutlineEntry], *, renames: bool = False
) -> OutlineChanges:
    ours, others = _by_title(mine), _by_title(theirs)
    new: list[OutlineEntry] = _unheaded(mine, theirs)
    gone: list[OutlineEntry] = _unheaded(theirs, mine)
    moved: list[tuple[OutlineEntry, OutlineEntry]] = []
    for key in dict.fromkeys([*ours, *others]):
        added, lost, shifted = _paired(ours.get(key, []), others.get(key, []))
        new, gone, moved = [*new, *added], [*gone, *lost], [*moved, *shifted]
    renamed = _renamed(new, gone) if renames else []
    kept_new = [entry for entry in new if all(entry is not now for _was, now in renamed)]
    kept_gone = [entry for entry in gone if all(entry is not was for was, _now in renamed)]
    return OutlineChanges(_in_order(kept_new), _in_order(kept_gone), tuple(moved), tuple(renamed))


def _renamed(new: Sequence[OutlineEntry], gone: Sequence[OutlineEntry]) -> list[tuple[OutlineEntry, OutlineEntry]]:
    titled = {entry.clause_id: entry for entry in gone if entry.headed}
    return [(titled[entry.clause_id], entry) for entry in new if entry.headed and entry.clause_id in titled]


def _tokens(text: str) -> list[str]:
    return _TOKEN_RE.findall(_LINE_BREAK_HYPHEN_RE.sub(r"\1", text))


def _spoken(tokens: Sequence[str]) -> str:
    text = _SPACE_AFTER_RE.sub(r"\1", _SPACE_BEFORE_RE.sub(r"\1", " ".join(tokens))).strip(" ,.;:")
    words = text.split(" ")
    cut = " ".join(words[:_MAX_QUOTED_WORDS]).rstrip(" ,.;:")
    return named(text if len(words) <= _MAX_QUOTED_WORDS else f"{cut} …")


def _hunk(kind: str, old: Sequence[str], new: Sequence[str], other: str) -> str:
    if kind == "insert":
        return f"adds {_spoken(new)}"
    if kind == "delete":
        return f"drops {_spoken(old)}"
    return f"says {_spoken(new)} where {other} says {_spoken(old)}"


def worded_change(mine: str, theirs: str, other: str) -> str | None:
    old, new = _tokens(theirs), _tokens(mine)
    hunks = [code for code in SequenceMatcher(None, old, new, autojunk=False).get_opcodes() if code[0] != "equal"]
    if not hunks or len(hunks) > _MAX_HUNKS:
        return None
    if any(max(i2 - i1, j2 - j1) > _MAX_HUNK_TOKENS for _kind, i1, i2, j1, j2 in hunks):
        return None
    if any(not any(token.isalnum() for token in [*old[i1:i2], *new[j1:j2]]) for _kind, i1, i2, j1, j2 in hunks):
        return None
    said = [_hunk(kind, old[i1:i2], new[j1:j2], other) for kind, i1, i2, j1, j2 in hunks]
    return f"Punkt 0 {' and '.join(said)}"

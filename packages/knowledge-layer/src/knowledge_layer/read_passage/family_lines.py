from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING
from typing import Any

from agent.common.door_calls import KNOWLEDGE_SEARCH
from agent.common.door_calls import door_call
from agent.common.edition_notes import edition_fact
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line

from .outline import OutlineEntry
from .outline import _outline_lines
from .outline import contents_note

if TYPE_CHECKING:
    from .family import FamilyMember

_MAX_MEMBER_OUTLINE_LINES = 60

_COMPANION_ORDER = ("explanatory_note", "guide", "amendment")

_YEAR_RE = re.compile(r"(?:19|20)\d\d")

_LETTERS_RE = re.compile(r"[\W_]+")

_COMPANION_WORDS = {"explanatory_note": "Erläuterungen", "guide": "Leitfaden", "amendment": "Änderungen"}

SAME_PLACES = "the same places as the edition above"


@dataclass(frozen=True)
class Companion:
    number: str
    kind: str
    title: str
    file_name: str
    document_id: str | None
    year: int

    @property
    def of_guide(self) -> bool:
        return "leitfaden" in f"{self.title} {self.file_name}".casefold()


def _year(*texts: str) -> int:
    found = _YEAR_RE.findall(" ".join(texts))
    return int(found[0]) if found else 0


def _number_key(number: str) -> tuple[int, ...]:
    return tuple(int(part) for part in number.split("."))


def _role(doc_class: str) -> str | None:
    return next((role for role in _COMPANION_ORDER if doc_class.endswith(f"_{role}")), None)


def _companion(row: Any, numbered: re.Pattern[str]) -> Companion | None:
    from agent.common.norm_registry import guess_display_title
    from agent.common.norm_registry import guess_doc_class

    file_name = str(getattr(row, "file_name", "") or "")
    kind = _role(str(getattr(row, "doc_class", "") or "")) or _role(guess_doc_class(file_name))
    title = str(getattr(row, "display_title", "") or "").strip() or guess_display_title(file_name) or ""
    number = numbered.search(title)
    if kind is None or number is None:
        return None
    document_id = getattr(row, "document_id", None)
    return Companion(number.group(1), kind, title, file_name, document_id, _year(title, file_name))


def companions_of(rows: Sequence[Any], label: str, shown: Sequence[FamilyMember]) -> tuple[Companion, ...]:
    head, _, family_key = label.rpartition(" ")
    numbered = re.compile(rf"{re.escape(head)} (\d+(?:\.\d+)?)")
    years = {member.number: _year(member.title, member.file_name) for member in shown}
    wanted = set(years) | {family_key}
    found = [
        companion
        for companion in (_companion(row, numbered) for row in rows)
        if companion is not None
        and companion.number in wanted
        and (companion.number in years or companion.kind == "guide")
    ]
    chosen: dict[tuple[str, str], Companion] = {}
    for companion in sorted(found, key=lambda item: (item.year == years.get(item.number), item.year)):
        chosen[(companion.kind, companion.number, companion.of_guide)] = companion
    return tuple(
        sorted(
            chosen.values(),
            key=lambda item: (_number_key(item.number), item.of_guide, _COMPANION_ORDER.index(item.kind)),
        )
    )


def _document(document_id: str | None, title: str, fact: str) -> str:
    name = f"document {document_id} " if document_id else "document "
    return f"{name}{named(title)}" + (f", {fact}" if fact else "")


def _listed(items: Sequence[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


def _clauses_named(clauses: Sequence[str]) -> str:
    return f"Punkt {clauses[0]}" if len(clauses) == 1 else f"Punkte {_listed(clauses)}"


def _folded(text: str) -> str:
    return _LETTERS_RE.sub("", text.casefold())


def _zero_text(member: FamilyMember) -> str:
    zero = [chunk for chunk in member.chunks if _clause_of(chunk) == "0"]
    return _folded(" ".join(str(getattr(chunk, "content", "") or "") for chunk in zero))


def _clause_of(chunk: Any) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")


def _heading_changes(mine: Sequence[OutlineEntry], theirs: Sequence[OutlineEntry]) -> list[str]:
    titled = {_folded(entry.title): entry.clause_id for entry in theirs if entry.title}
    own = {_folded(entry.title) for entry in mine if entry.title}
    new = [entry.clause_id for entry in mine if entry.title and _folded(entry.title) not in titled]
    gone = [entry.clause_id for entry in theirs if entry.title and _folded(entry.title) not in own]
    moved = [
        (titled[_folded(entry.title)], entry.clause_id)
        for entry in mine
        if entry.title and titled.get(_folded(entry.title), entry.clause_id) != entry.clause_id
    ]
    if not (new or gone or moved):
        return [f"the same {len(mine)} Punkte under the same titles"]
    changes = [f"{_clauses_named(new)} under titles it lacks"] if new else []
    changes += [f"no Punkt titled as its {_clauses_named(gone)}"] if gone else []
    if moved:
        changes.append(f"its {_clauses_named([old for old, _ in moved])} as {_listed([now for _, now in moved])}")
    return changes


def _difference(member: FamilyMember, other: FamilyMember, stated: set[str]) -> str:
    changes = _heading_changes(member.entries, other.entries)
    mine, theirs = _zero_text(member), _zero_text(other)
    if mine and theirs:
        changes.append("Punkt 0 in the same words" if mine == theirs else "Punkt 0 in other words")
    if member.page_count and other.page_count:
        changes.append(f"{member.page_count} pages against {other.page_count}")
    fact = edition_fact(other.title, other.file_name)
    said = SAME_PLACES if fact and fact in stated else fact
    stated.add(fact)
    edition = member.title.rpartition(", ")[2] if ", " in member.title else "this edition"
    head = f"Other edition: {_document(other.document_id, other.title, said)}."
    return f"{head} Against it, {one_line(edition)} has {'; '.join(changes)}."


def _contents_head(member: FamilyMember) -> str:
    pages = f"; {member.page_count} pages" if member.page_count else ""
    if not member.entries:
        return f"Contents of {named(member.title)}{pages}:"
    first, last = member.entries[0], member.entries[-1]
    where = f" on p.{last.page}" if last.page else ""
    return f"Contents of {named(member.title)}, Punkte {first.clause_id} to {last.clause_id}, the last{where}{pages}:"


def _other_parts(label: str, shown: Sequence[FamilyMember], parts: Sequence[str]) -> list[str]:
    rest = [part for part in parts if part not in {member.number for member in shown}]
    if not rest:
        return []
    call = door_call(KNOWLEDGE_SEARCH, query=label)
    return ["", f"The other parts of {label}: {', '.join(rest)}. All of them: {call}"]


def _companion_word(companion: Companion) -> str:
    word = _COMPANION_WORDS[companion.kind]
    return f"{word} to the Leitfaden" if companion.of_guide and companion.kind != "guide" else word


def _companion_item(companion: Companion, year: int) -> str:
    edition = "" if companion.year == year else f" {named(companion.title)}"
    name = f" document {companion.document_id}" if companion.document_id else ""
    fact = edition_fact(companion.title, companion.file_name)
    return f"{_companion_word(companion)}{name}{edition}" + (f", {fact}" if fact else "")


def _read_with(companions: Sequence[Companion], shown: Sequence[FamilyMember]) -> list[str]:
    if not companions:
        return []
    years = {member.number: _year(member.title, member.file_name) for member in shown}
    lines = ["", "Read with it, the same edition unless named:"]
    for number in dict.fromkeys(companion.number for companion in companions):
        year = years.get(number, next(iter(years.values()), 0))
        items = [_companion_item(item, year) for item in companions if item.number == number]
        lines.append(f"{number}: {'; '.join(items)}")
    return lines


def family_trailer(
    label: str,
    shown: Sequence[FamilyMember],
    others: Sequence[FamilyMember],
    companions: Sequence[Companion],
    parts: Sequence[str],
) -> str:
    lines: list[str] = []
    stated: set[str] = set()
    for member in shown:
        lines += [
            _contents_head(member),
            *_outline_lines(member.entries, _MAX_MEMBER_OUTLINE_LINES, excerpts=False),
            *(_difference(member, other, stated) for other in others if other.number == member.number),
            "",
        ]
    first = next((member for member in shown if member.entries), None)
    lines += contents_note(first.title, first.entries) if first is not None else []
    return "\n".join([*lines, *_other_parts(label, shown, parts), *_read_with(companions, shown)])

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import TYPE_CHECKING
from typing import Any

from agent.common.door_calls import KNOWLEDGE_SEARCH
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from agent.common.edition_notes import edition_fact
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line

from .marked_clauses import MarkedClauses
from .outline import OutlineEntry
from .outline import _outline_lines
from .outline import contents_note
from .outline_changes import OutlineChanges
from .outline_changes import folded
from .outline_changes import outline_changes
from .outline_changes import worded_change

if TYPE_CHECKING:
    from .family import FamilyMember

_MAX_MEMBER_OUTLINE_LINES = 60

_COMPANION_ORDER = ("explanatory_note", "guide", "amendment")

_YEAR_RE = re.compile(r"(?:19|20)\d\d")

_GUIDE_WORD = "Leitfaden"

_GUIDE_NAMED_RE = re.compile(rf"{_GUIDE_WORD}\s*[„“\"]([^“”\"]+)[“”\"]")

_MAX_TITLE_CHARS = 80

_MIN_SHARED_WORDS = 3

SAME_PLACES = "in the same places as {edition}"


@dataclass(frozen=True)
class Companion:
    number: str
    kind: str
    title: str
    file_name: str
    document_id: str | None
    year: int
    cited: str = ""

    @property
    def of_guide(self) -> bool:
        return _GUIDE_WORD.casefold() in f"{self.title} {self.file_name}".casefold()


def _year(*texts: str) -> int:
    found = _YEAR_RE.findall(" ".join(texts))
    return int(found[0]) if found else 0


def edition_year(member: FamilyMember) -> int:
    return _year(member.title, member.file_name)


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


def _guide_cited(shown: Sequence[FamilyMember]) -> str | None:
    for member in shown:
        text = _zero_raw(member)
        if _GUIDE_WORD.casefold() in text.casefold():
            named_as = _GUIDE_NAMED_RE.search(text)
            return named_as.group(1).strip() if named_as else ""
    return None


def companions_of(rows: Sequence[Any], label: str, shown: Sequence[FamilyMember]) -> tuple[Companion, ...]:
    head, _, family_key = label.rpartition(" ")
    numbered = re.compile(rf"{re.escape(head)} (\d+(?:\.\d+)?)")
    years = {member.number: _year(member.title, member.file_name) for member in shown}
    cited = _guide_cited(shown) if family_key not in years else None
    found = [
        companion if companion.number in years else replace(companion, cited=cited or "")
        for companion in (_companion(row, numbered) for row in rows)
        if companion is not None
        and (companion.number in years or (companion.number == family_key and companion.of_guide and cited is not None))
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


def _zero_raw(member: FamilyMember) -> str:
    zero = [chunk for chunk in member.chunks if _clause_of(chunk) == "0"]
    return " ".join(str(getattr(chunk, "content", "") or "") for chunk in zero)


def _zero_text(member: FamilyMember) -> str:
    return folded(_zero_raw(member))


def _clause_of(chunk: Any) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")


def _cut(title: str) -> str:
    title = one_line(title)
    return title if len(title) <= _MAX_TITLE_CHARS else title[:_MAX_TITLE_CHARS].rsplit(" ", 1)[0] + " …"


def _shared_words(titles: Sequence[str]) -> int:
    split = [one_line(title).split(" ") for title in titles]
    same = 0
    while all(len(words) > same + 1 and words[same] == split[0][same] for words in split):
        same += 1
    return same if len(titles) > 1 and same >= _MIN_SHARED_WORDS else 0


def _titled(entries: Sequence[OutlineEntry], first: str, shared: int) -> str:
    def title(entry: OutlineEntry) -> str:
        if entry.title == first or not shared:
            return _cut(entry.title)
        return _cut(f"… {' '.join(one_line(entry.title).split(' ')[shared:])}")

    return _listed([f"Punkt {entry.clause_id} {named(title(entry))}" for entry in entries])


def _edition_of(member: FamilyMember) -> str:
    return one_line(member.title.rpartition(", ")[2]) if ", " in member.title else "this edition"


def _heading_changes(member: FamilyMember, other: FamilyMember, marked: bool) -> list[str]:
    top = outline_changes(member.entries, other.entries)
    if top.none:
        return [_alike(member, other)]
    new, gone = top.new, top.gone
    first = (new or gone)[0].title if new or gone else ""
    shared = _shared_words([entry.title for entry in (*new, *gone)])
    changes = [f"New in {_edition_of(member)}: {_titled(new, first, shared)}"] if new and not marked else []
    if gone:
        verb = "is" if len(gone) == 1 else "are"
        changes.append(f"{_edition_of(other)}'s {_titled(gone, first, shared)} {verb} gone or renamed")
    if top.moved:
        olds, nows = [was.clause_id for was, _ in top.moved], [now.clause_id for _, now in top.moved]
        whose = "Its" if gone else f"{_edition_of(other)}'s"
        verb = "is now" if len(top.moved) == 1 else "are now"
        changes.append(f"{whose} {_clauses_named(olds)} {verb} {_listed(nows)}")
    return changes


def _alike(member: FamilyMember, other: FamilyMember) -> str:
    sub = _sub_changes(member, other)
    if sub.none and member.subentries and other.subentries:
        return f"The same {len(member.entries)} Punkte and {len(member.subentries)} sub-Punkte under the same titles"
    return f"The same {len(member.entries)} Punkte under the same titles"


def _stable(member: FamilyMember, other: FamilyMember) -> frozenset[str]:
    theirs = {entry.clause_id: folded(entry.title) for entry in other.entries}
    return frozenset(entry.clause_id for entry in member.entries if theirs.get(entry.clause_id) == folded(entry.title))


def _sub_changes(member: FamilyMember, other: FamilyMember) -> OutlineChanges:
    if not (member.subentries and other.subentries):
        return OutlineChanges()
    stable = _stable(member, other)
    mine = [entry for entry in member.subentries if entry.parent in stable]
    theirs = [entry for entry in other.subentries if entry.parent in stable]
    return outline_changes(mine, theirs, renames=True)


def _sub_named(entries: Sequence[OutlineEntry]) -> str:
    unheaded = [entry.clause_id for entry in entries if not entry.headed]
    items = [f"{entry.clause_id} {named(_cut(entry.title))}" for entry in entries if entry.headed]
    if unheaded:
        items.append(f"{_listed(unheaded)}, without a heading")
    return _listed(items)


def _sub_lines(member: FamilyMember, other: FamilyMember, marked: bool) -> list[str]:
    sub = _sub_changes(member, other)
    new = sub.new and not marked
    lines = [f"Among the sub-Punkte, new in {_edition_of(member)}: {_sub_named(sub.new)}"] if new else []
    if sub.gone:
        verb = "is" if len(sub.gone) == 1 else "are"
        lines.append(f"{_edition_of(other)}'s {_sub_named(sub.gone)} {verb} gone or renamed")
    lines += [f"{was.clause_id} {named(_cut(was.title))} is now {named(_cut(now.title))}" for was, now in sub.renamed]
    lines += [f"{was.clause_id} {named(_cut(was.title))} is now {now.clause_id}" for was, now in sub.moved]
    return lines


def _zero_line(member: FamilyMember, other: FamilyMember) -> str | None:
    mine, theirs = _zero_text(member), _zero_text(other)
    if not (mine and theirs):
        return None
    if mine == theirs:
        return "Punkt 0 in the same words"
    worded = worded_change(_zero_raw(member), _zero_raw(other), _edition_of(other))
    if worded is not None:
        return worded
    call = door_call(PASSAGE_READ, document=other.document_id or other.title, clause="0")
    return f"Punkt 0 in other words, its text there: {call}"


def _marked_title(clause: str, titles: dict[str, str], within: dict[str, int]) -> str:
    title = f"{clause} {named(_cut(titles[clause]))}" if clause in titles else clause
    count = within.get(clause, 0)
    if not count:
        return title
    return f"{title} with {count} sub-Punkte" if count > 1 else f"{title} with 1 sub-Punkt"


def _marks_line(member: FamilyMember, marks: MarkedClauses) -> str:
    titles = {entry.clause_id: entry.title for entry in (*member.entries, *member.subentries) if entry.headed}
    within = dict(marks.within_new)
    parts = [f"new {_marks_named([_marked_title(c, titles, within) for c in marks.new])}"] if marks.new else []
    parts += [f"changed in content {_marks_named(list(marks.changed))}"] if marks.changed else []
    parts += [f"only editorially {len(marks.editorial)} more"] if marks.editorial else []
    verb = "is" if marks.unread == 1 else "are"
    parts += [f"{marks.unread} of its passages {verb} not read for marks"] if marks.unread else []
    call = door_call(PASSAGE_READ, document=marks.document, changes=True)
    reach = "at every depth" if marks.complete else f"in the first {marks.read} of its passages, as far as was read"
    head = f"Its change list {named(marks.title)} marks against {marks.against}, {reach}"
    return f"{head}: {'; '.join(parts)}. Every marked change: {call}"


def _marks_named(items: Sequence[str]) -> str:
    return f"Punkt {items[0]}" if len(items) == 1 else f"Punkte {_listed(items)}"


def _difference(member: FamilyMember, other: FamilyMember, stated: dict[str, str], marks: MarkedClauses | None) -> str:
    marks = marks if marks is not None and marks.compares(other.title) else None
    full = marks is not None and marks.complete
    changes = [*_heading_changes(member, other, full), *_sub_lines(member, other, full)]
    if zero := _zero_line(member, other):
        changes.append(zero)
    if member.page_count and other.page_count:
        changes.append(f"{member.page_count} pages against {other.page_count}")
    if marks is not None:
        changes.append(_marks_line(member, marks))
    fact = edition_fact(other.title, other.file_name)
    said = SAME_PLACES.format(edition=named(stated[fact])) if fact and fact in stated else fact
    stated.setdefault(fact, other.title)
    head = f"Other edition: {_document(other.document_id, other.title, said)}."
    return f"{head} Against it: {'. '.join(changes)}."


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


def _companion_item(companion: Companion, shown: Sequence[FamilyMember]) -> str:
    item = _document(companion.document_id, companion.title, edition_fact(companion.title, companion.file_name))
    if not companion.cited or companion.kind != "guide":
        return item
    parts = _listed([member.number for member in shown])
    return f"{item}, which Punkt 0 of {parts} names as {named(companion.cited)}"


def _read_with(companions: Sequence[Companion], shown: Sequence[FamilyMember]) -> list[str]:
    if not companions:
        return []
    lines = ["", "Read with it:"]
    for number in dict.fromkeys(companion.number for companion in companions):
        items = [_companion_item(item, shown) for item in companions if item.number == number]
        lines.append(f"{number}: {'; '.join(items)}")
    return lines


def family_trailer(
    label: str,
    shown: Sequence[FamilyMember],
    others: Sequence[FamilyMember],
    companions: Sequence[Companion],
    parts: Sequence[str],
    marked: dict[str, MarkedClauses] | None = None,
) -> str:
    lines: list[str] = []
    stated: dict[str, str] = {}
    for member in shown:
        lines += [
            _contents_head(member),
            *_outline_lines(member.entries, _MAX_MEMBER_OUTLINE_LINES, excerpts=False),
            *(
                _difference(member, other, stated, (marked or {}).get(member.number))
                for other in others
                if other.number == member.number
            ),
            "",
        ]
    first = next((member for member in shown if member.entries), None)
    lines += contents_note(first.title, (*first.entries, *first.subentries)) if first is not None else []
    return "\n".join([*lines, *_other_parts(label, shown, parts), *_read_with(companions, shown)])

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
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


def _folded(text: str) -> str:
    return _LETTERS_RE.sub("", text.casefold())


def _zero_raw(member: FamilyMember) -> str:
    zero = [chunk for chunk in member.chunks if _clause_of(chunk) == "0"]
    return " ".join(str(getattr(chunk, "content", "") or "") for chunk in zero)


def _zero_text(member: FamilyMember) -> str:
    return _folded(_zero_raw(member))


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


def _heading_changes(member: FamilyMember, other: FamilyMember) -> list[str]:
    mine, theirs = member.entries, other.entries
    titled = {_folded(entry.title): entry.clause_id for entry in theirs if entry.title}
    own = {_folded(entry.title) for entry in mine if entry.title}
    new = [entry for entry in mine if entry.title and _folded(entry.title) not in titled]
    gone = [entry for entry in theirs if entry.title and _folded(entry.title) not in own]
    moved = [
        (titled[_folded(entry.title)], entry.clause_id)
        for entry in mine
        if entry.title and titled.get(_folded(entry.title), entry.clause_id) != entry.clause_id
    ]
    if not (new or gone or moved):
        return [f"The same {len(mine)} Punkte under the same titles"]
    first = (new or gone)[0].title if new or gone else ""
    shared = _shared_words([entry.title for entry in (*new, *gone)])
    changes = [f"New in {_edition_of(member)}: {_titled(new, first, shared)}"] if new else []
    if gone:
        verb = "is" if len(gone) == 1 else "are"
        changes.append(f"{_edition_of(other)}'s {_titled(gone, first, shared)} {verb} gone or renamed")
    if moved:
        olds, nows = [old for old, _ in moved], [now for _, now in moved]
        whose = "Its" if gone else f"{_edition_of(other)}'s"
        verb = "is now" if len(moved) == 1 else "are now"
        changes.append(f"{whose} {_clauses_named(olds)} {verb} {_listed(nows)}")
    return changes


def _difference(member: FamilyMember, other: FamilyMember, stated: dict[str, str]) -> str:
    changes = _heading_changes(member, other)
    mine, theirs = _zero_text(member), _zero_text(other)
    if mine and theirs:
        changes.append("Punkt 0 in the same words" if mine == theirs else "Punkt 0 in other words")
    if member.page_count and other.page_count:
        changes.append(f"{member.page_count} pages against {other.page_count}")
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
) -> str:
    lines: list[str] = []
    stated: dict[str, str] = {}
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

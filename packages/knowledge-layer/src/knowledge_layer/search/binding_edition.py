from __future__ import annotations

import re
from dataclasses import dataclass
from dataclasses import field

from .clause_numbers import cited_clauses
from .clause_numbers import named_clauses

YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
SITE_ROLES = frozenset({"binding", "interpretation"})
SCOPE_WORD_MIN = 5
CLAUSE_FIELD = "clause_id"
RULES_OF_NOTES = 8
SIBLINGS_FOR_OPENING = 2
SUB_CLAUSE = re.compile(r"\d+(?:\.\d+)+")
CLAUSES_WITH_PARTS = 24
CITED_FROM_FIRST = 6
CITED_RULES = 8


def _context_uses() -> tuple:
    from agent.common.knowledge_context import gate_policy
    from agent.common.knowledge_context import get_turn_knowledge_context

    context = get_turn_knowledge_context()
    if context is None or not gate_policy(context.gate).may_bind:
        return ()
    return context.uses


def _binding_uses() -> tuple:
    return tuple(use for use in _context_uses() if use.role == "binding")


def _lexemes(text: str | None) -> set[str]:
    from agent.common import german_text

    return set(german_text.analyze(text))


def _numbers(use) -> set[str]:
    return {word for word in _lexemes(use.designation) if any(char.isdigit() for char in word)}


def _name_words(use) -> set[str]:
    return _lexemes(f"{use.title or ''} {use.designation or ''}")


def _names(query_words: set[str], scope_words: set[str]) -> bool:
    return any(
        asked == word
        or word.isalpha()
        and (word.startswith(asked) and len(asked) >= SCOPE_WORD_MIN or asked.endswith(word))
        for asked in query_words
        for word in scope_words
    )


@dataclass
class _Site:
    query: str
    uses: tuple = field(default_factory=_context_uses)

    def __post_init__(self) -> None:
        self.by_edition = {use.edition_id: use for use in self.uses if use.edition_id}
        self.bound_works = {use.work_id for use in self.uses if use.role == "binding"}
        self.asked = _lexemes(self.query)
        self.years = set(YEAR.findall(self.query))

    def scope_words(self, use) -> set[str]:
        others = [other for other in self.uses if other.work_id != use.work_id]
        titles = set().union(*(_lexemes(other.title) for other in others))
        numbers = set().union(*(_numbers(other) for other in others if other.role != "interpretation"))
        words = {word for word in _lexemes(use.title) - titles if len(word) >= SCOPE_WORD_MIN}
        return words | (_numbers(use) - numbers) | _lexemes(" ".join(use.scope_terms))

    def scoped_out(self, use) -> bool:
        return use.scope_unsettled and not _names(self.asked, self.scope_words(use))

    def interpreted(self, use):
        return self.by_edition.get(use.related_edition_id) if use.related_edition_id else None

    def commentary_asked(self, use) -> bool:
        interpreted = self.interpreted(use)
        own = _name_words(use) - (_name_words(interpreted) if interpreted else set())
        return _names(self.asked, {word for word in own if len(word) >= SCOPE_WORD_MIN})

    def comments_out_of_place(self, use) -> bool:
        if not use.related_edition_id:
            return False
        interpreted = self.interpreted(use)
        return interpreted is None or interpreted.role == "binding" and self.scoped_out(interpreted)

    def out_of_place(self, edition_id: str | None) -> bool:
        if not edition_id or not self.bound_works:
            return False
        use = self.by_edition.get(edition_id)
        if use is not None and use.role == "binding":
            return self.scoped_out(use)
        if use is not None and use.role == "interpretation":
            return self.comments_out_of_place(use)
        beside = use is None or use.work_id in self.bound_works
        return beside and not _named(edition_id, use, self.years)

    def names_edition(self, use) -> bool:
        return bool(use.edition_id and self.years and _named(use.edition_id, use, self.years) and self.names_work(use))

    def names_work(self, use) -> bool:
        from agent.common.family_query import listed_guideline_numbers

        numbers = listed_guideline_numbers(use.designation or "")
        if numbers:
            return numbers <= listed_guideline_numbers(self.query)
        own = {word for word in _lexemes(use.title) if len(word) >= SCOPE_WORD_MIN and not word.isdigit()}
        return bool(own) and _names(self.asked, own)

    def fit(self, edition) -> tuple[int, int]:
        words = {word for word in _lexemes(edition.designation or edition.title) if not any(c.isdigit() for c in word)}
        named = sum(_names(self.asked, {word}) for word in words)
        return named, named - len(words)

    def rule_of(self, chunk) -> tuple[str, str] | None:
        from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

        metadata = chunk.metadata or {}
        use = self.by_edition.get(metadata.get(KNOWLEDGE_EDITION_FIELD))
        clause = metadata.get(CLAUSE_FIELD)
        if use is None or use.role != "interpretation" or not clause or self.commentary_asked(use):
            return None
        interpreted = self.interpreted(use)
        return (interpreted.edition_id, clause) if interpreted is not None and interpreted.role == "binding" else None

    def opening_of(self, place: tuple[str | None, str | None]) -> tuple[str, str] | None:
        edition, clause = place
        use = self.by_edition.get(edition)
        if use is None or use.role != "binding" or not clause or not SUB_CLAUSE.fullmatch(clause):
            return None
        parent, _, number = clause.rpartition(".")
        return (edition, f"{parent}.1") if number != "1" else None

    def cited_by(self, chunk) -> list[tuple[str, str]]:
        place = self.whole_place(chunk)
        if place is None or self.out_of_place(place[0]):
            return []
        edition, own = place
        return [(edition, clause) for clause in cited_clauses(getattr(chunk, "content", None)) if clause != own]

    def whole_place(self, chunk) -> tuple[str, str] | None:
        edition, clause = _place(chunk)
        use = self.by_edition.get(edition)
        if use is None or use.role != "binding" or not clause or not SUB_CLAUSE.fullmatch(clause):
            return None
        return edition, clause


def site_editions(query: str = "") -> list[str]:
    site = _Site(query)
    if not site.bound_works:
        return []
    return sorted(
        {use.edition_id for use in site.uses if use.role in SITE_ROLES and use.edition_id and not site.scoped_out(use)}
    )


def named_editions(query: str) -> list[str]:
    from .edition_changes import asks_for_changes

    if asks_for_changes(query):
        return []
    from agent.common.family_query import listed_guideline_numbers

    site = _Site(query)
    works: dict[frozenset[str], list] = {}
    for edition in _reachable(site.uses):
        if site.names_edition(edition):
            numbers = listed_guideline_numbers(edition.designation or "")
            works.setdefault(numbers or frozenset({edition.edition_id}), []).append(edition)
    return sorted(
        {each.edition_id for named in works.values() for each in named if site.fit(each) == max(map(site.fit, named))}
    )


@dataclass(frozen=True)
class _Edition:
    edition_id: str
    designation: str | None
    title: str | None
    edition_label: str | None


def _reachable(uses: tuple) -> list:
    from agent.common.knowledge_context import editions_in_reach

    known = {use.edition_id: use for use in uses if use.edition_id}
    for edition in editions_in_reach():
        held = _Edition(edition.edition_id, edition.designation, edition.title, edition.label)
        known.setdefault(edition.edition_id, held)
    return list(known.values())


def parts_out_of_scope(query: str) -> list[str]:
    site = _Site(query)
    return sorted({use.edition_id for use in site.uses if use.role == "binding" and site.scoped_out(use)})


def each_part_kept(ranked: list, reach: int, query: str) -> list:
    site = _Site(query)
    head = ranked[:reach]
    held = {_place(chunk)[0] for chunk in head}
    wanted = {place for chunk in head for place in (site.whole_place(chunk), site.rule_of(chunk)) if place}
    wanted |= {place for chunk in head for place in site.cited_by(chunk)}
    texts = [chunk for chunk in ranked[reach:] if _place(chunk) in wanted and not is_table(chunk)]
    rules = {site.rule_of(chunk) for chunk in head} - {None} - {_place(chunk) for chunk in [*head, *texts]}
    tables = {id(chunk) for chunk in _stand_ins(ranked[reach:], rules)}
    kept = [chunk for chunk in ranked[reach:] if any(chunk is each for each in texts) or id(chunk) in tables]
    later = [
        chunk
        for chunk in ranked[reach:]
        if _place(chunk) not in wanted and _place(chunk)[0] not in held and site.out_of_place(_place(chunk)[0])
    ]
    return head + kept + _best_of_each_part(later, site)


def _stand_ins(chunks: list, rules: set) -> list:
    return list(
        {_place(chunk): chunk for chunk in reversed(chunks) if _place(chunk) in rules and is_table(chunk)}.values()
    )


def kept_together(capped: list, ordered: list, query: str) -> list:
    from .chunk_noise import is_hollow_chunk

    site = _Site(query)
    left = [chunk for chunk in ordered if all(chunk is not each for each in capped) and not is_hollow_chunk(chunk)]
    together: list = []
    groups: dict[int, int] = {}
    present = {_place(chunk) for chunk in capped}
    for rank, chunk in enumerate(capped):
        rule = site.rule_of(chunk)
        rule = rule if rule and not site.out_of_place(rule[0]) else None
        cited = site.cited_by(chunk) if rank < CITED_FROM_FIRST else []
        places = {rule, site.whole_place(chunk), *(place for place in cited if place not in present)} - {None}
        joined = _joined([o for o in left if id(o) not in groups], rule, places, present)
        present |= {_place(each) for each in joined}
        groups |= {id(each): rank for each in (chunk, *joined)} if joined else {}
        together += [*(o for o in joined if _place(o) == rule), chunk, *(o for o in joined if _place(o) != rule)]
    held = {id(chunk) for chunk in _best_of_each_part([c for c in capped if site.out_of_place(_place(c)[0])], site)}
    return _within(_parts_together(together, site), _pairs_in_cap(capped, site, groups), held, len(capped))


def _pairs_in_cap(capped: list, site: _Site, groups: dict[int, int]) -> dict[int, int]:
    paired = dict(groups)
    for rank, chunk in enumerate(capped):
        rule = site.rule_of(chunk) if id(chunk) not in paired else None
        found = [each for each in capped if rule and _place(each) == rule and id(each) not in paired]
        paired |= {id(each): rank for each in (chunk, *found)} if found else {}
    return paired


def _joined(left: list, rule, places: set, present: set) -> list:
    texts = [chunk for chunk in left if _place(chunk) in places and not is_table(chunk)]
    if rule is None or rule in present or any(_place(chunk) == rule for chunk in texts):
        return texts
    return [*_stand_ins(left, {rule}), *texts]


def _within(chunks: list, groups: dict[int, int], held: set[int], size: int) -> list:
    keep = {id(chunk) for chunk in chunks if id(chunk) in held}
    for rank in dict.fromkeys(sorted(groups.values())):
        members = {id(chunk) for chunk in chunks if groups.get(id(chunk)) == rank}
        keep |= members if len(keep) + len(members) <= size else set()
    dropped = {_place(chunk) for chunk in chunks if id(chunk) in groups and id(chunk) not in keep}
    rest = [id(chunk) for chunk in chunks if id(chunk) not in keep | groups.keys() and _place(chunk) not in dropped]
    keep |= set(rest[: max(0, size - len(keep))])
    return [chunk for chunk in chunks if id(chunk) in keep]


def held_clauses(chunks: list, query: str) -> dict[str, list[str]]:
    site = _Site(query)
    places = [
        place for place in dict.fromkeys(map(site.whole_place, chunks)) if place and not site.out_of_place(place[0])
    ]
    held: dict[str, list[str]] = {}
    for edition, clause in places[:CLAUSES_WITH_PARTS]:
        held.setdefault(edition, []).append(clause)
    return held


def rules_missing(chunks: list, query: str) -> dict[str, list[str]]:
    site = _Site(query)
    held = list(dict.fromkeys(map(_place, chunks)))
    notes = [
        rule
        for rule in dict.fromkeys(map(site.rule_of, chunks))
        if rule and SUB_CLAUSE.fullmatch(rule[1]) and not site.out_of_place(rule[0])
    ]
    rules = [rule for rule in dict.fromkeys([*_openings([*held, *notes], site), *notes]) if rule not in held]
    cited = [place for place in dict.fromkeys(p for chunk in chunks for p in site.cited_by(chunk)) if place not in held]
    missing: dict[str, list[str]] = {}
    for edition, clause in dict.fromkeys([*rules[:RULES_OF_NOTES], *cited[:CITED_RULES]]):
        missing.setdefault(edition, []).append(clause)
    return missing


def _openings(places: list, site: _Site) -> list[tuple[str, str]]:
    siblings: dict[tuple[str, str], set[str]] = {}
    for place in places:
        opening = site.opening_of(place)
        if opening is not None and not site.out_of_place(opening[0]):
            siblings.setdefault(opening, set()).add(place[1])
    return [opening for opening, clauses in siblings.items() if len(clauses) >= SIBLINGS_FOR_OPENING]


def binds_here(edition_id: str | None, file_name: str | None) -> bool:
    name = (file_name or "").rsplit("/", 1)[-1].lower()
    return any(
        (edition_id and use.edition_id == edition_id) or (name and name in (f.lower() for f in use.corpus_files))
        for use in _binding_uses()
    )


def _named(edition_id: str, use, years: set[str]) -> bool:
    names = f"{edition_id} {use.edition_label or ''}" if use else edition_id
    return any(year in names for year in years)


def _place(chunk) -> tuple[str | None, str | None]:
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    metadata = chunk.metadata or {}
    return metadata.get(KNOWLEDGE_EDITION_FIELD), metadata.get(CLAUSE_FIELD)


def _leads_first(chunks: list, site: _Site) -> list:
    rules_first = _lifted(chunks, site.rule_of, ahead=True)
    openings = _lifted(rules_first, lambda chunk: site.opening_of(_place(chunk)), ahead=False)
    return _parts_together(_cited_after(openings, site), site)


def _cited_after(chunks: list, site: _Site) -> list:
    placed: dict[int, object] = {}
    for rank, chunk in enumerate(chunks):
        cited = site.cited_by(chunk) if rank < CITED_FROM_FIRST and id(chunk) not in placed else []
        followers = [
            next((other for other in chunks if _place(other) == place and id(other) not in placed), None)
            for place in cited
        ]
        placed |= {id(each): each for each in (chunk, *followers) if each is not None and id(each) not in placed}
    return list(placed.values())


def _parts_together(chunks: list, site: _Site) -> list:
    parts: dict[object, list] = {}
    for chunk in chunks:
        place = site.whole_place(chunk)
        parts.setdefault(place if place and (place not in parts or not is_table(chunk)) else id(chunk), []).append(
            chunk
        )
    return [part for group in parts.values() for part in (sorted(group, key=_reading_order) if group[1:] else group)]


def is_table(chunk) -> bool:
    return (chunk.metadata or {}).get("content_type") == "table"


def _reading_order(chunk) -> tuple:
    from agent.knowledge.base import document_position

    return document_position(chunk.metadata, chunk.chunk_id)


def _lifted(chunks: list, lead, *, ahead: bool) -> list:
    placed: dict[int, object] = {}
    for chunk in chunks:
        place = lead(chunk)
        lifted = next((other for other in chunks if place and _place(other) == place and id(other) not in placed), None)
        pair = (lifted, chunk) if ahead else (chunk, lifted)
        placed |= {id(each): each for each in pair if each is not None and id(each) not in placed}
    return list(placed.values())


def _best_of_each_part(behind: list, site: _Site) -> list:
    best: dict[str, object] = {}
    for chunk in behind:
        edition, _ = _place(chunk)
        use = site.by_edition.get(edition)
        if use is not None and use.role == "binding":
            best.setdefault(edition, chunk)
    return list(best.values())


def binding_editions_first(chunks, query: str, room: int = 0) -> list:
    site = _Site(query)
    last = [site.out_of_place(_place(chunk)[0]) for chunk in chunks]
    ahead = _leads_first([chunk for chunk, out in zip(chunks, last, strict=True) if not out], site)
    behind = [chunk for chunk, out in zip(chunks, last, strict=True) if out]
    kept = _best_of_each_part(behind, site)
    slot = min(len(ahead), max(0, room - len(kept))) if room else len(ahead)
    rest = [chunk for chunk in behind if all(chunk is not each for each in kept)]
    editions = frozenset(named_editions(query))
    ordered = _named_first(ahead[:slot] + kept + ahead[slot:] + rest, editions)
    return _named_clauses_first(ordered, named_clauses(query), editions or _guideline_asked(ordered, site))


def _named_first(chunks: list, named: frozenset[str]) -> list:
    first = [chunk for chunk in chunks if _place(chunk)[0] in named]
    return first + [chunk for chunk in chunks if _place(chunk)[0] not in named]


def _guideline_asked(chunks: list, site: _Site) -> frozenset[str]:
    binding = [use for use in site.uses if use.role == "binding" and use.edition_id and not site.scoped_out(use)]
    named = {use.work_id for use in binding if site.names_work(use)}
    leading = next((place[0] for place in map(site.whole_place, chunks) if place), None)
    works = named or {use.work_id for use in binding if use.edition_id == leading}
    return frozenset(use.edition_id for use in binding if use.work_id in works)


def _named_clauses_first(chunks: list, named: frozenset[str], editions: frozenset[str]) -> list:
    first = [chunk for chunk in chunks if _place(chunk)[0] in editions and _place(chunk)[1] in named]
    return first + [chunk for chunk in chunks if all(chunk is not each for each in first)]

from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from knowledge_layer.search import binds_here

from .family_lines import Companion
from .family_lines import companions_of
from .family_lines import edition_year
from .family_lines import family_trailer
from .fetch import _fetch_query
from .marked_clauses import change_lists_read
from .models import PassageTarget
from .outline import OutlineEntry
from .outline import _scope_chunks
from .outline import outline_for
from .targets import _documents_in

logger = logging.getLogger("knowledge_layer.read_passage.tool")

_MAX_FAMILY_SCOPE_CHUNKS = 2


@dataclass(frozen=True)
class FamilyMember:
    number: str
    title: str
    chunks: tuple[Any, ...]
    entries: tuple[OutlineEntry, ...]
    structural: bool = False
    subentries: tuple[OutlineEntry, ...] = ()
    binding: bool = False
    file_name: str = ""
    document_id: str | None = None
    page_count: int | None = None


@dataclass(frozen=True)
class FamilyOverview:
    label: str
    members: tuple[FamilyMember, ...]
    chunks: tuple[Any, ...]
    trailer: str
    structural: bool = False
    others: tuple[FamilyMember, ...] = ()
    parts: tuple[str, ...] = ()

    @property
    def opened_files(self) -> frozenset[str]:
        return frozenset(chunk.file_name for chunk in self.chunks if getattr(chunk, "file_name", None))

    @property
    def preamble(self) -> str:
        shown = [member.number for member in self.members]
        held = list(self.parts) or shown
        count = f"{len(held)} part" if len(held) == 1 else f"{len(held)} parts"
        head = f"{self.label}: {count} ({', '.join(held)})"
        if len(shown) < len(held):
            head += f", here {', '.join(shown)}"
        binding = [member.binding for member in self.members]
        which = _WHICH[(all(binding), any(binding))]
        span = "[1] is" if len(self.chunks) == 1 else f"[1] to [{len(self.chunks)}] are"
        others = ", how the other edition differs" if self.others else ""
        tail = f"at the end, its contents to the last Punkt{others} and what to read with it"
        return f"{head}. {span} Punkt 0 of {which}; {tail}."


_WHICH = {
    (True, True): "the edition that binds here",
    (False, True): "the edition that binds here, or else the newest",
    (False, False): "the newest edition",
}


class FamilyUnreadable(RuntimeError): ...


def _member_title(file_name: str, stored: str = "") -> str:
    if stored:
        return stored
    from agent.common.norm_registry import guess_display_title

    try:
        return guess_display_title(file_name) or file_name
    except Exception:  # noqa: BLE001 — a missing title helper must not hide the file
        return file_name


def _base_rows() -> list[Any]:
    from agent.common.source_kinds import Shelf

    try:
        from agent.knowledge.inventory import get_turn_documents

        return [row for row in get_turn_documents() if str(getattr(row, "shelf", "") or "") == str(Shelf.BASE)]
    except Exception:  # noqa: BLE001 — no turn bound is a valid standalone run
        logger.debug("No turn inventory for the family lookup", exc_info=True)
        return []


async def _corpus(base: Any, family_key: str) -> tuple[list[Any], list[Any]]:
    from agent.common.norm_registry import oib_families
    from agent.knowledge.inventory import get_norm_families

    rows = _base_rows()
    if not any(family.key == family_key for family in oib_families(rows)):
        rows = await _documents_in(base.collection)
    return list(get_norm_families()) or oib_families(rows), rows


async def _read_member(target: PassageTarget, number: str, page_count: int | None) -> FamilyMember | None:
    outline = await outline_for([target], _fetch_query(target.file_name, None, None))
    if not outline.chunks:
        if outline.failures:
            logger.warning("Family member %s could not be read", target.file_name, exc_info=outline.failures[0])
        return None
    return FamilyMember(
        number=number,
        title=_member_title(target.file_name, target.title or ""),
        chunks=tuple(_scope_chunks(outline.chunks)[:_MAX_FAMILY_SCOPE_CHUNKS]),
        entries=tuple(entry for entry in outline.entries if entry.depth == 1),
        structural=outline.structural,
        subentries=tuple(entry for entry in outline.entries if entry.depth == 2) if outline.complete else (),
        binding=binds_here(None, target.file_name),
        file_name=target.file_name,
        document_id=target.document_id or _document_id(outline.chunks),
        page_count=page_count,
    )


def _document_id(chunks: Sequence[Any]) -> str | None:
    from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

    found = (str((getattr(chunk, "metadata", None) or {}).get(DOCUMENT_ID_FIELD) or "") for chunk in chunks)
    return next((value for value in found if value), None)


def binding_first(members: Sequence[FamilyMember]) -> tuple[FamilyMember, ...]:
    parts = list(dict.fromkeys(member.number for member in members))
    return tuple(
        sorted(members, key=lambda member: (parts.index(member.number), not member.binding)),
    )


def _shown_and_others(members: Sequence[FamilyMember]) -> tuple[tuple[FamilyMember, ...], tuple[FamilyMember, ...]]:
    shown: dict[str, FamilyMember] = {}
    others: list[FamilyMember] = []
    for member in members:
        if member.number in shown:
            others.append(member)
        else:
            shown[member.number] = member
    return tuple(shown.values()), tuple(others)


def _change_lists(
    base: Any, companions: Sequence[Companion], shown: Sequence[FamilyMember]
) -> dict[str, PassageTarget]:
    years = {member.number: edition_year(member) for member in shown}
    return {
        companion.number: PassageTarget(
            base.collection,
            companion.file_name,
            str(base.shelf),
            document_id=companion.document_id,
            title=companion.title,
        )
        for companion in companions
        if companion.kind == "amendment"
        and not companion.of_guide
        and companion.year
        and companion.year == years.get(companion.number)
    }


def _targets(base: Any, family: Any, rows: Sequence[Any], part: str | None) -> list[tuple[PassageTarget, str, Any]]:
    by_file = {str(getattr(row, "file_name", "")): row for row in rows}
    held = zip(
        family.file_members or family.members,
        family.files,
        family.titles or ("",) * len(family.files),
        strict=True,
    )
    return [
        (
            PassageTarget(
                base.collection,
                file_name,
                str(base.shelf),
                document_id=getattr(by_file.get(file_name), "document_id", None),
                title=title or None,
            ),
            number,
            getattr(by_file.get(file_name), "page_count", None),
        )
        for number, file_name, title in held
        if part is None or number == part
    ]


async def family_overview(entries: Sequence[Any], family_key: str, part: str | None = None) -> FamilyOverview | None:
    from agent.common.source_kinds import Shelf

    base = next((entry for entry in entries if getattr(entry, "shelf", None) is Shelf.BASE), None)
    if base is None:
        return None
    families, rows = await _corpus(base, family_key)
    family = next((item for item in families if item.key == family_key), None)
    if family is None:
        return None
    held = tuple(dict.fromkeys(family.members))
    narrowed = part if part in held else None
    targets = _targets(base, family, rows, narrowed)
    read = await asyncio.gather(*(_read_member(*target) for target in targets), return_exceptions=True)
    for failure in (item for item in read if isinstance(item, BaseException)):
        logger.warning("Family member skipped", exc_info=failure)
    members = binding_first([item for item in read if isinstance(item, FamilyMember)])
    if not members:
        raise FamilyUnreadable(f"no part of {family.label} could be read")
    shown, others = _shown_and_others(members)
    parts = held if narrowed else tuple(member.number for member in shown)
    companions = companions_of(rows, family.label, shown)
    marked = await change_lists_read(_change_lists(base, companions, shown))
    chunks = tuple(chunk for member in shown for chunk in member.chunks)
    logger.info("Family overview: %s read %d member(s), shows %d", family.label, len(members), len(shown))
    return FamilyOverview(
        label=family.label,
        members=shown,
        chunks=chunks,
        trailer=family_trailer(family.label, shown, others, companions, parts, marked),
        structural=all(member.structural for member in members),
        others=others,
        parts=parts,
    )

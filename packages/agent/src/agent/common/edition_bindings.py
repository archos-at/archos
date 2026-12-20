from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from datetime import timedelta

from agent.common.wire_values import day_of
from agent.common.wire_values import public_url_of
from agent.common.wire_values import strings_of
from agent.common.wire_values import text_of

MAX_EDITIONS = 200
MAX_BINDING_TERRITORIES = 32
MAX_DEVIATIONS = 8
MAX_BINDING_PERIODS = 64
PENDING_RULES = ("keep_earlier", "take_new", "no_rule")


@dataclass(frozen=True)
class Transition:
    pending: str
    pending_on: str
    provision: str


@dataclass(frozen=True)
class EditionBinding:
    territory: str
    work_id: str
    title: str
    address: str | None = None
    since: str | None = None
    source_url: str | None = None
    designation: str | None = None
    deviations: tuple[str, ...] = ()
    until: str | None = None
    transition: Transition | None = None

    @property
    def law(self) -> str:
        return self.designation or self.title

    def holds_on(self, day: str) -> bool:
        return (self.since or "") <= day and (self.until is None or day <= self.until)


@dataclass(frozen=True)
class EditionBindings:
    edition_id: str
    label: str
    bindings: tuple[EditionBinding, ...] = ()
    corpus_files: tuple[str, ...] = ()
    designation: str | None = None
    title: str = ""
    interprets: str | None = None
    periods: tuple[EditionBinding, ...] = ()

    @property
    def binding_in(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys(binding.territory for binding in self.bindings))

    def laws_in(self, territory: str) -> tuple[str, ...]:
        return tuple(dict.fromkeys(binding.law for binding in self.bindings if binding.territory == territory))

    @property
    def name(self) -> str:
        return ", ".join(part for part in (self.designation or self.title, self.label) if part)

    def law_until(self, binding: EditionBinding) -> str | None:
        if not binding.since:
            return binding.until
        cursor = binding.since
        for period in sorted(self._segments_within(binding), key=lambda period: period.since or ""):
            if (period.since or "") > cursor:
                return _shifted(period.since or "", -1)
            if period.until is None:
                return binding.until
            cursor = max(cursor, _shifted(period.until, 1))
        return binding.until

    def _segments_within(self, binding: EditionBinding) -> list[EditionBinding]:
        return [
            period
            for period in self.periods
            if period.territory == binding.territory
            and period.since
            and (binding.since or "") <= period.since
            and (binding.until is None or period.since <= binding.until)
        ]


def _shifted(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def _transition(value: object) -> Transition | None:
    if not isinstance(value, dict) or value.get("pending") not in PENDING_RULES:
        return None
    pending_on, provision = day_of(value.get("pendingOn")), text_of(value.get("provision"))
    return Transition(value["pending"], pending_on, provision) if pending_on and provision else None


def _edition_bindings(value: object, limit: int = MAX_BINDING_TERRITORIES) -> tuple[EditionBinding, ...]:
    items = value if isinstance(value, list) else []
    return tuple(
        EditionBinding(
            territory=item["territory"],
            work_id=item["workId"],
            title=item["title"],
            address=text_of(item.get("address")),
            since=day_of(item.get("since")),
            source_url=public_url_of(item.get("sourceUrl")),
            designation=text_of(item.get("designation")),
            deviations=strings_of(item.get("deviations"))[:MAX_DEVIATIONS],
            until=day_of(item.get("until")),
            transition=_transition(item.get("transition")),
        )
        for item in items[:limit]
        if isinstance(item, dict) and all(text_of(item.get(name)) for name in ("territory", "workId", "title"))
    )


def parse_editions(value: object) -> tuple[EditionBindings, ...]:
    items = value if isinstance(value, list) else []
    return tuple(
        EditionBindings(
            edition_id=item["editionId"],
            label=item["label"].strip(),
            bindings=_edition_bindings(item.get("bindings")),
            corpus_files=strings_of(item.get("corpusFiles")),
            designation=text_of(item.get("designation")),
            title=text_of(item.get("title")) or "",
            interprets=text_of(item.get("interprets")),
            periods=_edition_bindings(item.get("periods"), MAX_BINDING_PERIODS),
        )
        for item in items[:MAX_EDITIONS]
        if isinstance(item, dict) and text_of(item.get("editionId")) and text_of(item.get("label"))
    )

from __future__ import annotations

from datetime import date
from typing import Any
from typing import Literal

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field

DOSSIER_VERSION = 2

DOCUMENT_TYPES = (
    "submission_drawing",
    "construction_drawing",
    "site_plan",
    "zoning_plan",
    "building_description",
    "fire_safety_concept",
    "structural_analysis",
    "energy_certificate",
    "building_physics",
    "soil_report",
    "expert_report",
    "permit",
    "application",
    "meeting_minutes",
    "correspondence",
    "offer",
    "invoice",
    "contract",
    "specification",
    "schedule",
    "calculation",
    "photo",
    "legal_text",
    "other",
)
PARTY_ROLES = ("client", "architect", "engineer", "authority", "contractor", "author", "other")
DATE_KINDS = ("issued", "plan_date", "received", "valid_until", "meeting", "deadline", "other")
FACT_KEYS = (
    "building_class",
    "storeys_above_ground",
    "storeys_below_ground",
    "building_height",
    "escape_level",
    "gross_floor_area",
    "usable_floor_area",
    "plot_area",
    "floor_area_ratio",
    "site_coverage_ratio",
    "units",
    "parking_spaces",
    "use",
    "construction_method",
    "escape_route_length",
    "room_height",
    "energy_class",
    "heating_demand",
)

DocumentType = Literal[DOCUMENT_TYPES]  # type: ignore[valid-type]
PartyRole = Literal[PARTY_ROLES]  # type: ignore[valid-type]
DateKind = Literal[DATE_KINDS]  # type: ignore[valid-type]
FactKey = Literal[FACT_KEYS]  # type: ignore[valid-type]

MAX_PARTIES = 8
MAX_DATES = 8
MAX_FACTS = 24
MAX_QUOTE_CHARS = 240
MAX_TEXT_CHARS = 300


def _text(value: Any, limit: int = MAX_TEXT_CHARS) -> str | None:
    if not isinstance(value, str):
        return None
    value = " ".join(value.split())
    return value[:limit] or None


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DossierParty(_Strict):
    role: PartyRole = Field(description="The party's role in the project.")
    name: str = Field(description="The name as the document writes it.")


class DossierDate(_Strict):
    kind: DateKind = Field(description="What the date is.")
    date: str = Field(description="YYYY-MM-DD.")


class DossierPlace(_Strict):
    address: str | None = Field(description="Street and number of the building site; null when not stated.")
    municipality: str | None = Field(description="The Gemeinde; null when not stated.")
    state: str | None = Field(description="The Bundesland; null when not stated.")


class DossierFact(_Strict):
    key: FactKey = Field(description="Which fact.")
    value: str = Field(description="The value as written, without its unit.")
    unit: str | None = Field(description="The unit as written; null when there is none.")
    page: int | None = Field(description="The page, from the [Seite N] marker; null when unclear.")
    quote: str | None = Field(description="The words the value stands in, verbatim; null when none.")


class DossierReply(_Strict):
    document_type: DocumentType = Field(description="What the document is.")
    title: str | None = Field(description="The document's own title; null when it has none.")
    summary: str = Field(description="One German sentence.")
    parties: list[DossierParty] = Field(description="At most 8.")
    dates: list[DossierDate] = Field(description="At most 8.")
    place: DossierPlace | None = Field(description="The building site; null when the document names none.")
    facts: list[DossierFact] = Field(description="At most 24.")


def _date_or_none(value: Any) -> str | None:
    try:
        return date.fromisoformat(str(value).strip()).isoformat()
    except ValueError:
        return None


def _fact(fact: DossierFact) -> dict[str, Any] | None:
    value = _text(fact.value, 80)
    if not value:
        return None
    return {
        "key": fact.key,
        "value": value,
        "unit": _text(fact.unit, 20),
        "page": fact.page if isinstance(fact.page, int) and fact.page > 0 else None,
        "quote": _text(fact.quote, MAX_QUOTE_CHARS),
    }


def dossier_record(reply: DossierReply) -> dict[str, Any]:
    parties = [{"role": party.role, "name": name} for party in reply.parties if (name := _text(party.name, 160))][
        :MAX_PARTIES
    ]
    dates = [{"kind": entry.kind, "date": iso} for entry in reply.dates if (iso := _date_or_none(entry.date))][
        :MAX_DATES
    ]
    place = None
    if reply.place is not None:
        fields = {
            "address": _text(reply.place.address, 160),
            "municipality": _text(reply.place.municipality, 80),
            "state": _text(reply.place.state, 40),
        }
        place = fields if any(fields.values()) else None
    return {
        "version": DOSSIER_VERSION,
        "document_type": reply.document_type,
        "title": _text(reply.title, 200),
        "summary": _text(reply.summary, 500),
        "parties": parties,
        "dates": dates,
        "place": place,
        "facts": [record for fact in reply.facts if (record := _fact(fact))][:MAX_FACTS],
    }


def own_document_type(dossier: dict[str, Any] | None) -> str | None:
    value = (dossier or {}).get("document_type")
    return value if value in DOCUMENT_TYPES else None


MAX_CHANGES = 12


def _folded(value: Any) -> str:
    return " ".join(str(value or "").split()).casefold().replace(",", ".")


def _stated(dossier: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    stated: dict[str, dict[str, Any]] = {}
    for fact in (dossier or {}).get("facts") or []:
        if isinstance(fact, dict) and fact.get("key") and fact.get("value") and fact["key"] not in stated:
            stated[fact["key"]] = fact
    return stated


def fact_changes(before: dict[str, Any] | None, after: dict[str, Any] | None) -> list[dict[str, Any]]:
    old, new = _stated(before), _stated(after)
    if not old or not new:
        return []
    changes = []
    for key in [k for k in FACT_KEYS if k in old or k in new]:
        was, now = old.get(key), new.get(key)
        if (
            was
            and now
            and (_folded(was["value"]), _folded(was.get("unit")))
            == (
                _folded(now["value"]),
                _folded(now.get("unit")),
            )
        ):
            continue
        changes.append(
            {
                "key": key,
                "before": _with_unit(was),
                "after": _with_unit(now),
                "page": (now or {}).get("page"),
            }
        )
    return changes[:MAX_CHANGES]


def _with_unit(fact: dict[str, Any] | None) -> str | None:
    if not fact:
        return None
    unit = fact.get("unit")
    return f"{fact['value']} {unit}" if unit else str(fact["value"])

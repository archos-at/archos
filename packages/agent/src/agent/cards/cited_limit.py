"""The limits a formula card is held to, each with the passage that states it."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.cards.card_model import CardModel
from agent.cards.schematic_cards import NormReference

_NUMBER = re.compile(r"\d+(?:[.,]\d+)?")

_PLUS_MINUS = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:±|\+/-)\s*(\d+(?:[.,]\d+)?)")


def _decimal(text: str) -> float:
    return float(text.replace(",", "."))


def _figures_of(excerpt: str) -> list[float]:
    ranges = [(_decimal(middle), _decimal(margin)) for middle, margin in _PLUS_MINUS.findall(excerpt)]
    ends = [end for middle, margin in ranges for end in (middle - margin, middle + margin)]
    return [_decimal(number) for number in _NUMBER.findall(excerpt)] + ends


def _quoted(reference: NormReference, *figures: float | None) -> None:
    if not reference.excerpt or not reference.edition:
        raise ValueError("a limit needs `reference.edition` and `reference.excerpt`, the passage's own words")
    written = _figures_of(reference.excerpt)
    missing = [figure for figure in figures if figure is not None and all(abs(figure - one) > 1e-9 for one in written)]
    if missing:
        raise ValueError(
            f"{', '.join(f'{figure:g}' for figure in missing)} is not written in `reference.excerpt`: quote the "
            "passage that states it, or leave the limit out"
        )


_REFERENCE = (
    "The passage you read this turn that states every figure here: document and edition as the passage names them, "
    "and in `excerpt` its own words, the figures included. Join two places with ' … '"
)


class CitedLimit(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "The limit that applies to THIS case, taken from a passage you read this turn.\n"
                "\n"
                "You decide which row and which clause apply, from the project's facts. Leave the limit out when you\n"
                "have not read the passage or cannot tell which case applies: the card then shows the number without\n"
                "a verdict. Never write one from memory."
            )
        }
    )

    at_least: float | None = Field(default=None, description="Lowest permitted value, in the quantity's unit")
    at_most: float | None = Field(default=None, description="Highest permitted value, in the quantity's unit")
    reduced_by_percent: float | None = Field(
        default=None,
        gt=0,
        lt=100,
        description="When the passage asks for a tabulated value to be undercut by a share: that share",
    )
    reference: NormReference = Field(description=_REFERENCE)

    @model_validator(mode="after")
    def _is_the_passage_s(self) -> CitedLimit:
        if self.at_least is None and self.at_most is None:
            raise ValueError("a limit needs `at_least`, `at_most` or both")
        if self.at_least is not None and self.at_most is not None and self.at_least >= self.at_most:
            raise ValueError("`at_least` must be below `at_most`")
        _quoted(self.reference, self.at_least, self.at_most, self.reduced_by_percent)
        return self


class RaisedShare(CardModel):
    percent: float = Field(description="The required share in %, in place of the base share")
    beyond_overhang_m: float = Field(description="The overhang in m beyond which it applies")


class ShareIncrement(CardModel):
    percent_per_metre: float = Field(description="Added per started metre, in % of the floor area")
    beyond_m: float = Field(description="The length in m from which the started metres count")


class DaylightLimit(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "The required Lichteintrittsfläche as the passage you read this turn sets it, with what raises it.\n"
                "\n"
                "The card derives the share for the room from these figures, also when the reader changes the room.\n"
                "Leave out what the passage does not say. Never write a figure from memory."
            )
        }
    )

    base_percent: float = Field(description="The required share of the floor area in %")
    raised: RaisedShare | None = Field(default=None, description="A higher share under an overhang")
    per_overhang: ShareIncrement | None = Field(default=None, description="The increment for a deep overhang")
    per_depth: ShareIncrement | None = Field(default=None, description="The increment for a deep room")
    reference: NormReference = Field(description=_REFERENCE)

    @model_validator(mode="after")
    def _is_the_passage_s(self) -> DaylightLimit:
        parts = (self.raised, self.per_overhang, self.per_depth)
        figures = [value for part in parts if part is not None for value in part.model_dump().values()]
        _quoted(self.reference, self.base_percent, *figures)
        return self


_WORD = re.compile(r"[^\W_]+(?:[.,]\d+)*|[±%]")

_JOINED = re.compile(r"\s*(?:…|\.\.\.|\[…\])\s*")


def _words(text: str) -> str:
    return f" {' '.join(_WORD.findall(unicodedata.normalize('NFKC', text).casefold()))} "


def _is_read(limit: dict[str, Any], read: str) -> bool:
    places = [_words(place) for place in _JOINED.split(limit["reference"]["excerpt"]) if _words(place).strip()]
    return bool(places) and all(place in read for place in places)


def drop_unread_limits(card: dict[str, Any], tool_texts: str) -> int:
    """Take out each limit whose quoted passage no tool returned: the number stays, its verdict goes."""
    leaves = card.get("components") or [] if card.get("type") == "surface" else [card]
    formulas = [leaf["formula"] for leaf in leaves if isinstance(leaf.get("formula"), dict)]
    limits = [(formula, key) for formula in formulas for key in formula if key == "limit" or key.endswith("_limit")]
    if not any(formula[key] for formula, key in limits):
        return 0
    read = _words(tool_texts)
    unread = [(formula, key) for formula, key in limits if formula[key] and not _is_read(formula[key], read)]
    for formula, key in unread:
        del formula[key]
    return len(unread)

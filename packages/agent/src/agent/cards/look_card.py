from typing import Annotated
from typing import Any
from typing import Literal

from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.cards.card_model import CardModel

MAX_LOOK_ITEMS = 12
MAX_LOOK_COUNTS = 4
MAX_COUNT_RINGS = 400


UUID_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


NOT_A_DATA_URL = r"^(?!\s*[dD][aA][tT][aA]:)"


Share = Annotated[float, Field(ge=0, le=1)]


def refuse_data_urls(value: Any, path: str = "card") -> None:
    if isinstance(value, str):
        if value.lstrip()[:5].lower() == "data:":
            raise ValueError(f"{path}: a look card holds an address, never image bytes (a `data:` URL)")
    elif isinstance(value, dict):
        for key, item in value.items():
            refuse_data_urls(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            refuse_data_urls(item, f"{path}[{index}]")


class LookDocument(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={
            "description": "The document looked at: its id when it is a workspace document, its file name, its shelf."
        },
    )

    id: str | None = Field(
        default=None,
        pattern=UUID_PATTERN,
        description="The workspace document's id; absent for a base-corpus document or when it was not resolved",
    )
    name: str = Field(min_length=1, max_length=300, pattern=NOT_A_DATA_URL, description="The file name")
    shelf: Literal["stored", "base"] = Field(
        default="stored",
        description="`stored`: a document of the office or the project; `base`: the platform corpus (Basiswissen)",
    )


class LookItem(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={
            "description": (
                "One place on the document: a look the agent took, a box or pointer it showed the room "
                "(`reference`), or a place the answer is about (`answer`): named by its letter, or, without one, "
                "the place the question framed."
            )
        },
    )

    origin: Literal["look", "reference", "answer"] = Field(
        default="look",
        description=(
            "`look`: the agent looked here; `reference`: the agent pointed the room here; `answer`: the answer names "
            "this place by its `letter`, or, without one, it is the place the question framed"
        ),
    )
    letter: str | None = Field(
        default=None,
        pattern=r"^[A-Z]$",
        description=(
            "The letter the answer names an `answer` place by, A, B, … in this message only; absent on the place "
            "the question framed"
        ),
    )
    page: int = Field(ge=1, description="The page, from 1")
    frame: Literal["page", "image"] = Field(
        default="page", description="`page`: the region is on the page as shown; `image`: on the embedded image"
    )
    scope: Literal["overview", "region", "point"] = Field(
        description="`overview`: the whole page or image; `region`: a box on it; `point`: a pointer"
    )
    region: list[Share] | None = Field(
        default=None,
        min_length=4,
        max_length=4,
        description="[x, y, w, h] as shares of the frame, origin top left; x + w and y + h at most 1",
    )
    point: list[Share] | None = Field(
        default=None, min_length=2, max_length=2, description="[x, y] of a pointer, as shares of the page"
    )
    image_index: int | None = Field(default=None, ge=0, description="The embedded image, for frame `image`")
    revision_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9_.-]+$",
        description="The Fassung looked at; absent means the document's current Fassung",
    )
    question: str | None = Field(
        default=None, max_length=200, pattern=NOT_A_DATA_URL, description="What the agent looked for"
    )
    reading: str | None = Field(
        default=None, max_length=300, pattern=NOT_A_DATA_URL, description="The first thing read there"
    )
    label: str | None = Field(
        default=None, max_length=80, pattern=NOT_A_DATA_URL, description="A reference's label, as the room saw it"
    )
    where: str | None = Field(
        default=None, max_length=60, pattern=NOT_A_DATA_URL, description="The region in words, e.g. „oben rechts“"
    )

    @model_validator(mode="after")
    def _a_place(self) -> LookItem:
        if self.region is not None:
            x, y, w, h = self.region
            if w <= 0 or h <= 0 or x + w > 1 + 1e-6 or y + h > 1 + 1e-6:
                raise ValueError("the region reaches past the frame or has no area: x + w and y + h are at most 1")
        if self.scope == "region" and self.region is None:
            raise ValueError("a `region` item names its region")
        if self.scope == "point" and self.point is None:
            raise ValueError("a `point` item names its point")
        if self.frame == "image" and self.image_index is None:
            raise ValueError("an `image` frame names its `image_index`")
        if self.letter is not None and self.origin != "answer":
            raise ValueError("only an `answer` place carries a letter")
        return self


class LookRing(CardModel):
    model_config = ConfigDict(
        json_schema_extra={"description": "One place a count found: a ring around it on the page, without a number."}
    )

    region: list[Share] = Field(
        min_length=4, max_length=4, description="[x, y, w, h] of the symbol as shares of the page, origin top left"
    )
    unsure: bool = Field(default=False, description="A place that may be one but was not clearly so: drawn dashed")


class LookCount(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={"description": "A count the answer states, with a ring for every place it found."},
    )

    page: int = Field(ge=1, description="The page counted, from 1")
    what: str | None = Field(
        default=None, max_length=80, pattern=NOT_A_DATA_URL, description="What was counted, as it was asked"
    )
    within: list[Share] | None = Field(
        default=None,
        min_length=4,
        max_length=4,
        description="[x, y, w, h] of the area counted, as shares of the page; absent for the whole page",
    )
    revision_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9_.-]+$",
        description="The Fassung counted; absent means the Fassung current when the answer was given",
    )
    total: int = Field(ge=0, description="The places found for sure")
    unsure: int = Field(default=0, ge=0, description="The places to check: they may be one, but were not clearly so")
    rings: list[LookRing] = Field(
        max_length=MAX_COUNT_RINGS,
        description=(
            "A ring per place found, sure ones first, in reading order; fewer than `total` and `unsure` together "
            "when the count listed fewer places than it found"
        ),
    )


class LookCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "Where the agent looked on one document in this turn, and what it showed the room there.\n"
                "\n"
                "System-emitted (``tools/look/cards.py``) once the answer is final, from the\n"
                "looks the answer relies on; the model cannot emit it (``SYSTEM_CARD_TYPES``)."
            )
        }
    )

    type: Literal["look"] = "look"
    document: LookDocument
    items: list[LookItem] = Field(
        max_length=MAX_LOOK_ITEMS, description="The places, in the order the agent reached them"
    )
    counts: list[LookCount] | None = Field(
        default=None,
        max_length=MAX_LOOK_COUNTS,
        description="The counts the answer states on this document, each with its places ringed",
    )

    @model_validator(mode="after")
    def _something_on_it(self) -> LookCard:
        if not self.items and not self.counts:
            raise ValueError("a look card holds a place or a count")
        return self

    @model_validator(mode="before")
    @classmethod
    def _no_bytes(cls, data: Any) -> Any:
        refuse_data_urls(data)
        return data

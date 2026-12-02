from typing import Annotated
from typing import Any
from typing import Literal

from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.cards.card_model import CardModel
from agent.cards.look_card import NOT_A_DATA_URL
from agent.cards.look_card import UUID_PATTERN
from agent.cards.look_card import Share
from agent.cards.look_card import refuse_data_urls

MAX_REVISION_CHANGES = 12


MAX_REVISION_SUMMARY = 8

TriageKind = Literal["dimension", "layout", "opening", "label", "equipment", "sheet", "graphics"]


class RevisionCompareTriage(CardModel):
    model_config = ConfigDict(
        json_schema_extra={"description": "What the decision model saw at a change: its kind and whether it matters."}
    )

    kind: TriageKind = Field(description="Which kind of change it is")
    sure: Share = Field(description="How sure the decision model is of the kind")
    matters: Share = Field(
        description="How likely an architect checking the revision needs to look here; under 0.5 the card folds it"
    )


class RevisionCompareChange(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={"description": "One change, boxed on the page (the same frame on both Fassungen)."},
    )

    region: list[Share] = Field(
        min_length=4,
        max_length=4,
        description="[x, y, w, h] as shares of the page, origin top left; x + w and y + h at most 1",
    )
    label: str = Field(min_length=1, max_length=200, pattern=NOT_A_DATA_URL, description="What changed there")
    triage: RevisionCompareTriage | None = Field(
        default=None, description="The triage of the change; absent when the decision model did not answer"
    )

    @model_validator(mode="after")
    def _a_box(self) -> RevisionCompareChange:
        x, y, w, h = self.region
        if w <= 0 or h <= 0 or x + w > 1 + 1e-6 or y + h > 1 + 1e-6:
            raise ValueError("the region reaches past the page or has no area: x + w and y + h are at most 1")
        return self


class RevisionCompareCard(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={
            "description": (
                "The same page of an older and a newer Fassung, side by side, with the changes boxed on each.\n"
                "\n"
                "System-emitted (``tools/workspace/cards.py``) from a ``document-revision-compare``\n"
                "result; the model cannot emit it (``SYSTEM_CARD_TYPES``). The boxes were found\n"
                "on the newer page and are drawn at the same place on the older one."
            )
        },
    )

    type: Literal["revision_compare"] = "revision_compare"
    older_id: str = Field(pattern=UUID_PATTERN, description="The older Fassung's workspace document id")
    newer_id: str = Field(pattern=UUID_PATTERN, description="The newer Fassung's workspace document id")
    older_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=255,
        pattern=NOT_A_DATA_URL,
        description="The older Fassung's file name, when the comparison named it; the side's label",
    )
    newer_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=255,
        pattern=NOT_A_DATA_URL,
        description="The newer Fassung's file name, when the comparison named it; the side's label",
    )
    page: int = Field(ge=1, description="The page compared, from 1; the same page of both Fassungen")
    changes: list[RevisionCompareChange] = Field(
        default_factory=list, max_length=MAX_REVISION_CHANGES, description="The boxed changes; empty when none"
    )
    summary: list[Annotated[str, Field(min_length=1, max_length=400, pattern=NOT_A_DATA_URL)]] = Field(
        min_length=1, max_length=MAX_REVISION_SUMMARY, description="What changed, in short sentences"
    )
    alignment: list[Annotated[float, Field(allow_inf_nan=False)]] | None = Field(
        default=None,
        min_length=6,
        max_length=6,
        description=(
            "[a, b, c, d, e, f] when both Fassungen were read as drawings: a point (x, y) in shares of the older "
            "page lies at (a·x + c·y + e, b·x + d·y + f) on the newer, so the older side's boxes are drawn there"
        ),
    )

    @model_validator(mode="before")
    @classmethod
    def _no_bytes(cls, data: Any) -> Any:
        refuse_data_urls(data)
        return data

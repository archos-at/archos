from typing import Literal

from pydantic import ConfigDict
from pydantic import Field

from agent.cards.card_model import CardModel
from agent.cards.look_card import NOT_A_DATA_URL
from agent.cards.look_card import UUID_PATTERN


class PlanCheckCard(CardModel):
    model_config = ConfigDict(
        regex_engine="python-re",
        json_schema_extra={
            "description": (
                "A plan check the agent drew up, as the person decides and follows it: the check plan with Start,\n"
                "Change and Discard while it is planned, its progress while it runs, its counts once done.\n"
                "\n"
                "System-emitted (``tools/workspace/cards.py``) from a ``plan-check-create`` result; the model\n"
                "cannot emit it (``SYSTEM_CARD_TYPES``). The card carries ids only and reads the check live."
            )
        },
    )

    type: Literal["plan_check"] = "plan_check"
    plan_check_id: str = Field(pattern=UUID_PATTERN, description="The plan check's id")
    project_id: str = Field(pattern=UUID_PATTERN, description="The project the check belongs to")
    title: str = Field(
        min_length=1,
        max_length=200,
        pattern=NOT_A_DATA_URL,
        description="The check's title when it was drawn up; the live check's title wins",
    )

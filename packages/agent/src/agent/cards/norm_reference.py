from typing import Literal

from pydantic import ConfigDict
from pydantic import Field

from agent.cards.card_model import CardModel

Provenance = Literal["declared", "computed", "inferred"]


class NormReference(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "A verifiable pointer into a regulation (the atom of grounding).\n"
                "\n"
                "Every required value carries one so the architect can verify it against\n"
                "the source. A reference nothing retrieved cannot be verified, so never make one up."
            )
        }
    )

    document: str = Field(min_length=1, description="Regulation name, e.g. 'OIB-Richtlinie 2', 'ÖNORM B 1600'")
    section: str | None = Field(default=None, description="Clause/table, e.g. 'Pkt. 5.1.1', 'Tabelle 1b'")
    edition: str | None = Field(default=None, description="Edition/year, e.g. 'Ausgabe Mai 2023'")
    excerpt: str | None = Field(default=None, description="Literal quoted sentence grounding the value (<= ~200 chars)")

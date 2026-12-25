from __future__ import annotations

import logging
from typing import Any

from pydantic import BaseModel
from pydantic import Field

logger = logging.getLogger(__name__)


def report_cards(raw: Any) -> list[dict] | None:
    if not isinstance(raw, list):
        return None
    cards = [card for card in raw if isinstance(card, dict)]
    return cards or None


class InternalJobOutcomeResponse(BaseModel):
    job_id: str
    status: str = Field(..., description="submitted, running, success, failure or interrupted")
    error: str | None = None
    report: str | None = None
    cards: list[dict] | None = None
    message: dict[str, Any] | None = Field(
        None, description="What the run message should hold: {content, metadata}; null while the job runs"
    )


class DataSource(BaseModel):
    id: str = Field(..., description="Unique identifier for the data source")
    name: str = Field(..., description="Display name")
    description: str | None = Field(default=None, description="Human-readable description")
    requires_auth: bool = Field(default=False, description="Whether user authentication is required")


class DataSourcesResponse(BaseModel):
    data_sources: list[DataSource] = Field(..., description="Registered data sources")
    vlm_available: bool = Field(
        default=False,
        description="Whether a vision model (VLM) is configured (derived from VLM API key presence)",
    )

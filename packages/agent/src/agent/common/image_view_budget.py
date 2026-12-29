from __future__ import annotations

import contextvars
from dataclasses import dataclass
from typing import Any
from typing import Literal

MAX_IMAGE_VIEWS_PER_TURN = 12
MAX_OVERVIEW_VIEWS_PER_TURN = 4
MAX_CONTACT_SHEETS_PER_TURN = 3
PAGES_PER_CONTACT_SHEET = 16

ViewKind = Literal["overview", "region", "contact_sheet"]
LookPeriod = Literal["turn", "five_minutes"]

_PERIOD_WORDS: dict[str, str] = {"turn": "this turn", "five_minutes": "in these 5 minutes"}
_CAP_WORDS: dict[str, str] = {"turn": "per turn", "five_minutes": "in 5 minutes"}


@dataclass(frozen=True)
class LooksSpent:
    looks: int = 0
    pages: int = 0
    sheets: int = 0
    regions: int = 0


class ImageViewBudget:
    def __init__(
        self,
        limit: int = MAX_IMAGE_VIEWS_PER_TURN,
        overview_limit: int = MAX_OVERVIEW_VIEWS_PER_TURN,
        sheet_limit: int = MAX_CONTACT_SHEETS_PER_TURN,
        *,
        of_a_turn: bool = True,
        period: LookPeriod = "turn",
    ) -> None:
        self.of_a_turn = of_a_turn
        self.period = period
        self.limit = limit
        self.overview_limit = overview_limit
        self.sheet_limit = sheet_limit
        self.used = 0
        self.overviews_used = 0
        self.sheets_used = 0
        self.regions_viewed = 0

    @property
    def remaining(self) -> int:
        return max(0, self.limit - self.used)

    @property
    def overviews_remaining(self) -> int:
        return min(self.remaining, max(0, self.overview_limit - self.overviews_used))

    @property
    def sheets_remaining(self) -> int:
        return min(self.remaining, max(0, self.sheet_limit - self.sheets_used))

    def try_consume(self, kind: ViewKind = "region") -> bool:
        if self.used >= self.limit:
            return False
        if kind == "overview":
            if self.overviews_used >= self.overview_limit:
                return False
            self.overviews_used += 1
        if kind == "contact_sheet":
            if self.sheets_used >= self.sheet_limit:
                return False
            self.sheets_used += 1
        self.used += 1
        return True

    def remaining_text(self) -> str:
        if not self.of_a_turn:
            return ""
        period = _PERIOD_WORDS[self.period]
        if self.remaining == 0:
            return f"0 looks left {period}, and no more come: go on without them and name what you did not look at."
        looks = "look" if self.remaining == 1 else "looks"
        sheets = "contact sheet" if self.sheets_remaining == 1 else "contact sheets"
        return (
            f"{self.remaining} {looks} left {period} ({self.overviews_remaining} of them whole pages, "
            f"{self.sheets_remaining} {sheets})."
        )


_budget_var: contextvars.ContextVar[ImageViewBudget | None] = contextvars.ContextVar("_image_view_budget", default=None)


def begin_image_view_budget(
    limit: int = MAX_IMAGE_VIEWS_PER_TURN,
    *,
    of_a_turn: bool = True,
    spent: LooksSpent | None = None,
    period: LookPeriod = "turn",
) -> contextvars.Token:
    budget = ImageViewBudget(limit, of_a_turn=of_a_turn, period=period)
    if spent is not None:
        budget.used, budget.overviews_used, budget.sheets_used = spent.looks, spent.pages, spent.sheets
        budget.regions_viewed = spent.regions
    return _budget_var.set(budget)


def looks_spent() -> LooksSpent | None:
    budget = _budget_var.get()
    if budget is None:
        return None
    return LooksSpent(
        looks=budget.used, pages=budget.overviews_used, sheets=budget.sheets_used, regions=budget.regions_viewed
    )


def looks_left() -> dict[str, Any] | None:
    budget = _budget_var.get()
    if budget is None or not budget.of_a_turn:
        return None
    return {
        "period": budget.period,
        "looks_left": budget.remaining,
        "pages_left": budget.overviews_remaining,
        "sheets_left": budget.sheets_remaining,
    }


def end_image_view_budget(token: contextvars.Token) -> None:
    _budget_var.reset(token)


def get_image_view_budget() -> ImageViewBudget | None:
    return _budget_var.get()


def try_consume_image_view(kind: ViewKind = "region") -> bool:
    budget = _budget_var.get()
    return True if budget is None else budget.try_consume(kind)


def remaining_views_text() -> str:
    budget = _budget_var.get()
    return "" if budget is None else budget.remaining_text()


def note_region_viewed() -> None:
    budget = _budget_var.get()
    if budget is not None:
        budget.regions_viewed += 1


def view_kind(region: object, *, contact_sheet: bool = False) -> ViewKind:
    return "contact_sheet" if contact_sheet else "overview" if region is None else "region"


def spent_text(tool: str, kind: ViewKind) -> str:
    budget = _budget_var.get()
    period = "turn" if budget is None else budget.period
    span = _CAP_WORDS[period]
    if kind == "contact_sheet" and budget is not None and budget.remaining > 0:
        return (
            f"[{tool}] Contact-sheet cap reached: at most {MAX_CONTACT_SHEETS_PER_TURN} contact sheets {span}. "
            f"Look at the pages you changed one by one instead; {budget.remaining_text()}"
        )
    if budget is not None and budget.remaining > 0:
        return (
            f"[{tool}] Whole-page cap reached: at most {MAX_OVERVIEW_VIEWS_PER_TURN} whole pages {span}. "
            f"Look at a region instead (region=[x, y, w, h]); {budget.remaining_text()}"
        )
    again = "" if period == "turn" else " Do not wait for them to pass: answer now and name what you did not look at."
    return (
        f"[{tool}] Look cap reached: at most {MAX_IMAGE_VIEWS_PER_TURN} looks {span}. "
        f"Answer from the text and the images already seen.{again}"
    )

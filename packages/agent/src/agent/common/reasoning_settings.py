import logging
from contextvars import ContextVar

from agent.common import bff_http
from agent.common.cached_settings import CachedSettings

logger = logging.getLogger(__name__)

_REQUEST_TIMEOUT_SECONDS = 5.0

_EFFORTS: frozenset[str] = frozenset({"none", "minimal", "low", "medium", "high", "xhigh"})

CHAT_EFFORTS: tuple[str, ...] = ("minimal", "low", "medium", "high", "xhigh")

_turn_effort: ContextVar[str | None] = ContextVar("turn_reasoning_effort", default=None)


def sanitize_reasoning_efforts(data: object) -> dict[str, str]:
    from agent.common.model_overrides import AgentGroup

    if not isinstance(data, dict):
        logger.warning("Ignoring reasoning efforts: expected JSON object, got %s", type(data).__name__)
        return {}

    valid_groups = {group.value for group in AgentGroup}
    efforts: dict[str, str] = {}
    for group, effort in data.items():
        if group not in valid_groups:
            logger.debug("Dropping reasoning effort for unknown agent group %r", group)
            continue
        if not isinstance(effort, str) or effort not in _EFFORTS:
            logger.warning("Dropping invalid reasoning effort %r for agent group %r", effort, group)
            continue
        efforts[group] = effort
    return efforts


def _fetch_efforts() -> dict[str, str]:
    if not bff_http.internal_token():
        return {}
    payload = bff_http.get_json("/api/internal/reasoning-efforts", timeout=_REQUEST_TIMEOUT_SECONDS)
    if not isinstance(payload, dict):
        return {}
    efforts = payload.get("efforts")
    return sanitize_reasoning_efforts(efforts) if efforts else {}


_efforts = CachedSettings[str]("reasoning_settings", lambda: _fetch_efforts())


def reset_reasoning_settings_cache() -> None:
    _efforts.reset()


def get_reasoning_effort(group: str) -> str | None:
    return _efforts.resolve().get(group)


def get_reasoning_efforts() -> dict[str, str]:
    return dict(_efforts.resolve())


def set_turn_reasoning_effort(effort: str | None) -> None:
    _turn_effort.set(effort if effort in CHAT_EFFORTS else None)


def get_turn_reasoning_effort() -> str | None:
    return _turn_effort.get()


def effort_of(llm: object) -> str | None:
    effort = getattr(llm, "reasoning_effort", None)
    return effort if effort in _EFFORTS else None

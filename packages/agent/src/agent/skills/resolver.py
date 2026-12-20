from __future__ import annotations

import logging
import os
from typing import Any

from agent.common import cache as shared_cache
from agent.skills import door
from agent.skills.models import MAX_NAME_CHARS
from agent.skills.models import Skill
from agent.skills.models import SkillValidationError
from agent.skills.models import build_skill_from_payload

logger = logging.getLogger(__name__)

_DEFAULT_TTL_SECONDS = 60
LAST_KNOWN_ALWAYS_TTL_SECONDS = 24 * 60 * 60


def _cache_ttl_seconds() -> float:
    raw = os.environ.get("SKILLS_CACHE_TTL_SECONDS")
    if not raw:
        return float(_DEFAULT_TTL_SECONDS)
    try:
        ttl = int(raw)
    except ValueError:
        return float(_DEFAULT_TTL_SECONDS)
    return float(ttl) if ttl > 0 else float(_DEFAULT_TTL_SECONDS)


PLATFORM_ORIGIN = "platform"

DELIVERY_ALWAYS = "always"


def _platform_row(row: dict[str, Any]) -> bool:
    return row.get("origin") == PLATFORM_ORIGIN


def _manifest_rows(files: Any) -> list[dict[str, Any]] | None:
    if not isinstance(files, list):
        return None
    return [{**entry, "is_text": entry.get("isText")} for entry in files if isinstance(entry, dict)]


def _build_org_skills(payload: Any) -> list[Skill]:
    if not isinstance(payload, list):
        return []
    skills: list[Skill] = []
    for row in payload:
        if not isinstance(row, dict):
            logger.warning("Dropping malformed org skill row (not an object)")
            continue
        platform = _platform_row(row)
        payload_flat = {
            "name": row.get("name"),
            "description": row.get("description"),
            "body": "",
            "metadata": row.get("metadata") or {},
            "license": row.get("license"),
            "compatibility": row.get("compatibility"),
            "allowed_tools": row.get("allowed_tools"),
            "delivery": row.get("delivery") if platform else None,
            "files": _manifest_rows(row.get("files")),
        }
        try:
            skill = build_skill_from_payload(payload_flat, origin="org", scope=row.get("scope"))
        except SkillValidationError as exc:
            logger.warning("Dropping invalid org skill row: %s", exc)
            continue
        skills.append(skill)
    return skills


def _always_rows(rows: list[Any]) -> list[Any]:
    return [
        row for row in rows if isinstance(row, dict) and _platform_row(row) and row.get("delivery") == DELIVERY_ALWAYS
    ]


class SkillResolver:
    def resolve(
        self,
        organization_id: str | None = None,
        *,
        project_id: str | None = None,
        user_id: str | None = None,
    ) -> tuple[Skill, ...]:
        by_name = {s.name: s for s in self._resolve_org_skills(organization_id, project_id=project_id, user_id=user_id)}
        return tuple(by_name.values())

    @property
    def _always_key(self) -> str:
        return "skills:always"

    def _resolve_org_skills(
        self, organization_id: str | None, *, project_id: str | None = None, user_id: str | None = None
    ) -> tuple[Skill, ...]:
        from agent.common.profiler import annotate_current_span

        cache_key = f"skills:{organization_id or '_'}:{project_id or '_'}:{user_id or '_'}"
        cached = shared_cache.get_json(cache_key)
        if cached is not None and isinstance(cached, list):
            known = self._known_org_names(cached)
            if known is not None:
                annotate_current_span(cache_skills="hit")
                return self._org_skills_from_rows(cached, known)
        annotate_current_span(cache_skills="miss")
        try:
            rows = self._fetch_org_skills(organization_id, project_id=project_id, user_id=user_id)
        except Exception as exc:  # noqa: BLE001 - fail open to the last-known always skills by design
            logger.warning("Skill resolution failed for org %s: %s", organization_id or "-", type(exc).__name__)
            return self._last_known_always()
        known = self._known_org_names(rows)
        if known is None:
            return self._last_known_always()
        shared_cache.set_json(cache_key, rows, _cache_ttl_seconds())
        shared_cache.set_json(self._always_key, _always_rows(rows), LAST_KNOWN_ALWAYS_TTL_SECONDS)
        return self._org_skills_from_rows(rows, known)

    def _last_known_always(self) -> tuple[Skill, ...]:
        rows = shared_cache.get_json(self._always_key)
        if not isinstance(rows, list):
            return ()
        known = self._known_org_names(rows)
        if known is None:
            return ()
        return self._org_skills_from_rows(_always_rows(rows), known)

    def _known_org_names(self, rows: Any) -> set[str] | None:
        if not isinstance(rows, list):
            logger.warning("Org skill payload is not a list; ignoring")
            return None
        names: set[str] = set()
        for row in rows:
            if not isinstance(row, dict):
                logger.warning("Dropping malformed org skill row (not an object)")
                continue
            name = row.get("name")
            if not isinstance(name, str) or not (0 < len(name) <= MAX_NAME_CHARS):
                logger.warning("Dropping org skill row without a valid name")
                continue
            names.add(name)
        return names

    def _org_skills_from_rows(self, rows: list[Any], known: set[str]) -> tuple[Skill, ...]:
        return tuple(s for s in _build_org_skills(rows) if s.name in known)

    def _fetch_org_skills(
        self, organization_id: str | None, *, project_id: str | None = None, user_id: str | None = None
    ) -> list[Any]:
        return door.read_catalog(project_id)

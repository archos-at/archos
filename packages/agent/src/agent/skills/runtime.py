from __future__ import annotations

import functools
import html
import logging
import re
from collections.abc import Generator
from collections.abc import Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from deepagents.backends import CompositeBackend
from deepagents.middleware.skills import SkillsMiddleware
from langchain.agents.middleware.types import ModelRequest

from .backend import RUN_SKILLS_ROOT
from .backend import SKILLS_ROOT
from .backend import SkillsBackend
from .backend import mounted_path
from .files import SkillFilesUnavailable
from .files import SkillFolders
from .files import platform_authored
from .legacy_names import canonical_skill_name
from .legacy_names import find_skill
from .models import Skill
from .models import preferred_cards
from .models import skill_hidden

logger = logging.getLogger(__name__)

SKILLS_PROMPT = (
    "## Skills\n"
    "Working methods you may follow, one line each. A skill is an offer: you decide whether the task is its subject.\n"
    "{skills_locations}{skills_load_warnings}\n\n"
    "{skills_list}\n\n"
    "To follow a skill, read its whole `SKILL.md` first with `read_file` at the path shown, passing `limit=1000`, "
    "then follow it. A skill that says to load another is asking you to read that one too."
)

_PINNED_HEADING = "### Given in full for this question"
_PINNED_DOCTRINE = (
    "This method is probably what the question is about, so it is here already: do not read it again. "
    "If your answer follows it, name it in the `skills_applied` field of your answer envelope; "
    "that is how the reader learns which method shaped the answer."
)
_CARDS_LINE = "Preferred cards: {types} — the author's preference, not a requirement."
_CARDS_HEADING = "## Preferred cards"
_CARDS_DOCTRINE = (
    "Where the content supports it, present the result as one of these cards: {types}. "
    "This is the skill author's preference, not a requirement — if none of them fits the "
    "result, pick the card that does or answer in prose. Never invent content just to fill "
    "one of these cards. Their exact shapes follow, so you can emit them without looking them up."
)


CATALOG_SOURCE = (SKILLS_ROOT, "Office")

EXPLAINED_BY_EXECUTE = frozenset({"code-mode"})


def _explained_by_a_tool(skill: Skill) -> bool:
    return skill.name in EXPLAINED_BY_EXECUTE and skill.delivery is not None


_NAMED_SKILL = re.compile(re.escape(RUN_SKILLS_ROOT) + r"([A-Za-z0-9][A-Za-z0-9_-]*)/")
_SCRIPT_SUFFIXES = (".js", ".mjs", ".ts", ".py")


def named_skills(text: str) -> list[str]:
    return list(dict.fromkeys(_NAMED_SKILL.findall(text)))


def imported_skills(files: dict[str, bytes]) -> list[str]:
    scripts = (body.decode("utf-8", "replace") for path, body in files.items() if path.endswith(_SCRIPT_SUFFIXES))
    return named_skills("\n".join(scripts))


def _mounted(backend: SkillsBackend) -> CompositeBackend:
    return CompositeBackend(default=backend, routes={SKILLS_ROOT: backend})


def skills_middleware(backend: Any) -> SkillsMiddleware:
    return SkillsMiddleware(backend=backend, sources=[CATALOG_SOURCE], system_prompt=SKILLS_PROMPT)


def preferred_cards_block(skill: Skill) -> str | None:
    cards = preferred_cards(skill.metadata)
    if not cards:
        return None
    types = ", ".join(f"`{card}`" for card in cards)
    block = f"{_CARDS_HEADING}\n{_CARDS_DOCTRINE.format(types=types)}"
    from agent.cards.catalog import render_card_details

    details = render_card_details(cards)
    return f"{block}\n\n{details}" if details else block


class SkillRuntime:
    def __init__(self, skills: Sequence[Skill] = (), *, project_id: str | None = None) -> None:
        self._by_name: dict[str, Skill] = {skill.name: skill for skill in skills}
        self._activated: list[str] = []
        self._pinned: list[str] = []
        self._folders = SkillFolders(project_id)
        self.backend = SkillsBackend(
            tuple(self._by_name.values()),
            folders=self._folders,
            on_read=self._record_activation,
            read_suffix=preferred_cards_block,
        )

    @property
    def skills(self) -> tuple[Skill, ...]:
        return tuple(self._by_name.values())

    def mounted(self) -> CompositeBackend:
        return _mounted(self.backend)

    @functools.cached_property
    def catalog(self) -> str | None:
        return self.catalog_block()

    def catalog_block(self) -> str | None:
        listed = [skill for skill in self.skills if not _explained_by_a_tool(skill)]
        if not listed:
            return None
        middleware = skills_middleware(_mounted(SkillsBackend(listed)))
        loaded = middleware.before_agent({}, None, None) or {}  # ty: ignore[invalid-argument-type]
        request = ModelRequest(model=None, messages=[], state=dict(loaded))  # ty: ignore[invalid-argument-type]
        message = middleware.modify_request(request).system_message
        return message.text if message is not None else None

    def pin(self, name: str) -> bool:
        skill = find_skill(self._by_name, name)
        if skill is None or skill.name in self._pinned:
            return False
        self._pinned.append(skill.name)
        return True

    @property
    def pinned(self) -> tuple[str, ...]:
        return tuple(self._pinned)

    def pinned_block(self) -> str | None:
        if not self._pinned:
            return None
        parts = [f"{_PINNED_HEADING}\n{_PINNED_DOCTRINE}"]
        for name in self._pinned:
            skill = self._by_name[name]
            body = skill.body.strip()
            cards = preferred_cards(skill.metadata)
            if cards:
                body = f"{body}\n\n{_CARDS_LINE.format(types=', '.join(f'`{c}`' for c in cards))}"
            attrs = f'name="{html.escape(name, quote=True)}" path="{html.escape(mounted_path(name), quote=True)}"'
            parts.append(f"<skill {attrs}>\n{body}\n</skill>")
        return "\n\n".join(parts)

    def prompt_block(self) -> str | None:
        blocks = [block for block in (self.catalog_block(), self.pinned_block()) if block]
        return "\n\n".join(blocks) or None

    @property
    def activated(self) -> tuple[str, ...]:
        return tuple(self._activated)

    @property
    def hidden_activated(self) -> tuple[str, ...]:
        return tuple(name for name in self._activated if skill_hidden(self._by_name[name].metadata))

    def _record_activation(self, skill: Skill) -> None:
        if skill.name in self._activated:
            return
        self._activated.append(skill.name)
        from .events import emit_skill_activated
        from .events import report_skill_activated

        emit_skill_activated(skill)
        report_skill_activated(skill)

    def record_applied(self, names: Sequence[str]) -> tuple[str, ...]:
        accepted: list[str] = []
        for raw in names:
            asked = canonical_skill_name(str(raw).strip().strip("`"))
            name = next((pinned for pinned in self._pinned if canonical_skill_name(pinned) == asked), None)
            if name is None:
                logger.debug("skills_applied names %r, which was not pinned this run; ignored", asked)
                continue
            if name in self._activated:
                continue
            self._record_activation(self._by_name[name])
            accepted.append(name)
        return tuple(accepted)

    def run_folders(self, code: str = "") -> tuple[dict[str, dict[str, bytes]], dict[str, str]]:
        folders: dict[str, dict[str, bytes]] = {}
        failed: dict[str, str] = {}
        wanted = [*self._activated, *self._pinned, *named_skills(code)]
        while wanted:
            skill = find_skill(self._by_name, wanted.pop(0))
            if skill is None or skill.name in folders or skill.name in failed or not platform_authored(skill):
                continue
            try:
                folders[skill.name] = self._folders.folder(skill)
            except SkillFilesUnavailable as exc:
                failed[skill.name] = str(exc)
                continue
            wanted.extend(imported_skills(folders[skill.name]))
        return folders, failed


_turn_skills: ContextVar[SkillRuntime | None] = ContextVar("turn_skills", default=None)


@contextmanager
def bound_skills(runtime: SkillRuntime | None) -> Generator[None]:
    token = _turn_skills.set(runtime)
    try:
        yield
    finally:
        _turn_skills.reset(token)


def current_skills() -> SkillRuntime | None:
    return _turn_skills.get()

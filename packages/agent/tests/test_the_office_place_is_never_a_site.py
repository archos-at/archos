from __future__ import annotations

import json
import re
from collections.abc import Iterator
from contextlib import suppress
from pathlib import Path
from types import ModuleType

import pytest

from agent.common import edition_notes
from agent.common import knowledge_context
from agent.knowledge.law_lookup import address
from agent.knowledge.law_lookup import description
from scripts.generate.model_facing_text import ROOT
from scripts.generate.model_facing_text import SNAPSHOT

MODEL_FACING_FILES = (
    SNAPSHOT,
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "execute" / "prompted_operations.json",
    ROOT / "apps" / "workspace" / "tests" / "fixtures" / "workspace" / "catalog.json",
    ROOT / "apps" / "workspace" / "tests" / "fixtures" / "backend-tools.schema.json",
)
PROMPT_MODULES = (knowledge_context, edition_notes, address, description)

OFFICE_PLACE_AS_SITE = re.compile(
    r"office[’']s (?:own |default )?(?:place|site|territory|land|state)\b|office[’']s default\b|"
    r"\bdefault place\b|\boffice default\b",
    re.IGNORECASE,
)


def _strings(value: object) -> Iterator[str]:
    if isinstance(value, str):
        yield value
        if value.lstrip().startswith(("{", "[")):
            with suppress(json.JSONDecodeError):
                yield from _strings(json.loads(value))
    elif isinstance(value, dict):
        for item in value.values():
            yield from _strings(item)
    elif isinstance(value, list | tuple | frozenset | set):
        for item in value:
            yield from _strings(item)


def _said(texts: Iterator[str]) -> list[str]:
    return sorted(
        {
            text[max(match.start() - 60, 0) : match.end() + 20]
            for text in texts
            for match in OFFICE_PLACE_AS_SITE.finditer(text)
        }
    )


def _constants(module: ModuleType) -> Iterator[str]:
    for name, value in vars(module).items():
        if name.lstrip("_").isupper():
            yield from _strings(value)


@pytest.mark.parametrize("path", MODEL_FACING_FILES, ids=lambda path: path.name)
def test_no_text_the_agent_reads_offers_the_office_s_place_as_a_project_s_site(path: Path) -> None:
    said = _said(_strings(json.loads(path.read_text(encoding="utf-8"))))

    assert said == [], f"{path.relative_to(ROOT)} offers the office's place for a project's site: {said}"


@pytest.mark.parametrize("module", PROMPT_MODULES, ids=lambda module: module.__name__)
def test_no_prompt_note_reads_the_law_for_the_office_s_place(module: ModuleType) -> None:
    said = _said(_constants(module))

    assert said == [], f"{module.__name__} offers the office's place for a project's site: {said}"


def test_the_check_sees_the_wording_it_refuses() -> None:
    for wording in (
        "omitted, the project's site or the office's default",
        "or the office’s default place",
        "the law is read for Wien, the office's default place",
        "The office’s own place is never assumed.",
    ):
        assert _said(iter([wording])), wording

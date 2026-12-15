from __future__ import annotations

import ast
import json
import re
from pathlib import Path

import pytest

from agent.tools.workspace import client
from agent.tools.workspace import presenters
from agent.tools.workspace import register

ROOT = Path(__file__).resolve().parents[5]
WORDS = json.loads((ROOT / "ci" / "german_stems.json").read_text(encoding="utf-8"))
STEM = re.compile("|".join(WORDS["stems"]))
PROSE_WORDS = frozenset(WORDS["prose_words"])
UMLAUT = re.compile(r"[äöüÄÖÜß]")

MODULES = [
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "workspace" / "client.py",
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "workspace" / "register.py",
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "workspace" / "cards.py",
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "workspace" / "presenters.py",
    ROOT / "packages" / "agent" / "src" / "agent" / "tools" / "workspace" / "pinned.py",
    ROOT / "apps" / "agent-host" / "src" / "agent_host" / "routes" / "internal_tools.py",
]

DOMAIN_DATA: list[tuple[str, str]] = []


def german_words(text: str) -> list[str]:
    for data, _reason in DOMAIN_DATA:
        text = text.replace(data, "")
    words = re.findall(r"[^\W\d_]+", text)
    return [w for w in words if UMLAUT.search(w) or STEM.search(w.lower()) or w.lower() in PROSE_WORDS]


def _constants(path: Path) -> list[tuple[str, str]]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return [
        (f"{path.relative_to(ROOT)}:{node.lineno}", node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
    ]


def test_the_detector_tells_german_from_english() -> None:
    assert german_words("Read the project record") == []
    assert german_words("Fehler beim Zugriff auf den Arbeitsbereich") == ["Fehler", "Arbeitsbereich"]
    assert german_words("the Bürobibliothek") == ["Bürobibliothek"]


@pytest.mark.parametrize("path", MODULES, ids=lambda path: path.name)
def test_every_string_the_model_can_read_is_english(path: Path) -> None:
    hits = [(where, german_words(text)) for where, text in _constants(path)]
    found = [f"{where}: {', '.join(sorted(set(words)))}" for where, words in hits if words]
    assert found == []


def test_the_texts_the_model_reads_at_run_time_are_english() -> None:
    texts = [
        *register.DESCRIPTIONS.values(),
        register._NO_ENVELOPE,
        presenters._PROPOSED_WITHOUT_CARD,
        register.RATE_LIMITED,
        client.ERROR_PREFIX,
    ]
    assert [text for text in texts if german_words(text)] == []

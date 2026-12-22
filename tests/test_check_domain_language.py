from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]

GERMAN = {"prose_words": ["vorschlag", "aufgabe"], "stems": ["fassung", "pruef"]}


@pytest.fixture(scope="module")
def checker():
    spec = importlib.util.spec_from_file_location(
        "check_domain_language", ROOT / "ci" / "checks" / "check_domain_language.py"
    )
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def measured(checker, tmp_path, context: str, vision: str = "The workspace.\n") -> dict:
    (tmp_path / "CONTEXT.md").write_text(context, encoding="utf-8")
    (tmp_path / "VISION.md").write_text(vision, encoding="utf-8")
    (tmp_path / "AGENTS.md").write_text("# Guide\n", encoding="utf-8")
    countries = lambda text: text.count("Austria")  # noqa: E731
    return checker.measure(tmp_path, checker.German(GERMAN), countries)


EMPTY = {"german_names": [], "country_names": [], "without_origin": [], "prose": {}}


def test_an_entry_named_in_english_with_its_source_passes(checker, tmp_path):
    current = measured(checker, tmp_path, "**Revision** (Fassung):\nOne state of a document.\n_From_: Git.\n")

    assert current == EMPTY
    assert checker.check_names(current, EMPTY) == []


def test_an_entry_named_in_german_fails_and_says_how_to_write_it(checker, tmp_path):
    current = measured(checker, tmp_path, "**Prüfbuch** (check log):\nA log.\n_Ours_: nothing keeps this.\n")

    findings = checker.check_names(current, EMPTY)

    assert len(findings) == 1 and "**English name** (German copy):" in findings[0]


def test_a_new_entry_without_its_source_fails_and_a_baselined_one_passes(checker, tmp_path):
    current = measured(checker, tmp_path, "**Issue**:\nA matter.\n\n**Shelf**:\nWhere a document lives.\n")

    findings = checker.check_names(current, {**EMPTY, "without_origin": ["Shelf"]})

    assert len(findings) == 1 and "„Issue“" in findings[0] and "_From_:" in findings[0]


def test_names_joined_by_and_are_one_entry_and_need_their_source(checker, tmp_path):
    current = measured(
        checker, tmp_path, "**Revision**:\nA state.\n_From_: Git.\n\n**Memory** and **knowledge**:\nWhat is kept.\n"
    )

    assert current["without_origin"] == ["Memory and knowledge"]
    assert "„Memory and knowledge“" in checker.check_names(current, EMPTY)[0]


def test_an_entry_named_after_a_country_fails_and_german_copy_in_parentheses_is_free(checker, tmp_path):
    named = measured(checker, tmp_path, "**Austria**:\nA country.\n_From_: ISO 3166.\n")
    copy = measured(checker, tmp_path, "**Revision** (Fassung in Austria):\nA state.\n_From_: Git.\n")

    assert named["country_names"] == ["Austria"]
    assert "named after one country" in checker.check_names(named, EMPTY)[0]
    assert copy["country_names"] == [] and checker.check_names(copy, EMPTY) == []


def test_an_entry_ends_at_the_next_section_so_a_later_source_line_is_not_its_own(checker, tmp_path):
    current = measured(checker, tmp_path, "**Issue**:\nA matter.\n\n## Next\n\n**Task**:\nWork.\n_From_: A2A.\n")

    assert current["without_origin"] == ["Issue"]


def test_german_as_copy_is_free_and_german_as_the_concept_counts(checker, tmp_path):
    copy = "The list reads „Vorschlag“, *Aufgabe* in the menu, `fassung_id` in old data.\n"
    concept = "A later Fassung replaces it, in Austria.\n"

    assert measured(checker, tmp_path, "", vision=copy)["prose"] == {}
    assert measured(checker, tmp_path, "", vision=concept)["prose"] == {"VISION.md": {"german": 1, "country": 1}}


def test_prose_may_fall_but_not_grow_and_a_fall_is_locked_in(checker):
    baseline = {**EMPTY, "prose": {"CONTEXT.md": {"german": 2, "country": 0}}}

    def prose(count: int) -> dict:
        return {**EMPTY, "prose": {"CONTEXT.md": {"german": count, "country": 0}}}

    assert checker.check_prose(prose(2), baseline) == []
    assert "baseline 2" in checker.check_prose(prose(3), baseline)[0]
    assert "--update" in checker.check_prose(prose(1), baseline)[0]
    assert checker.tightened(prose(1), baseline)["prose"] == {"CONTEXT.md": {"german": 1, "country": 0}}
    assert checker.tightened(prose(5), baseline)["prose"] == {"CONTEXT.md": {"german": 2, "country": 0}}


def test_the_tree_matches_its_baseline(checker, monkeypatch):
    monkeypatch.chdir(ROOT)

    assert checker.main([]) == 0
    assert json.loads((ROOT / "ci" / "domain_language_baseline.json").read_text(encoding="utf-8"))["german_names"] == []


def production_german(checker):
    return checker.German(json.loads((ROOT / "ci" / "german_stems.json").read_text(encoding="utf-8")))


def test_english_words_that_share_a_german_stem_are_english(checker):
    german = production_german(checker)

    assert german.found("Archiving and archival keep the archive.") == []
    assert german.found("Das Archivierung im Archivordner.") == ["Archivierung", "Archivordner"]


def test_an_entry_named_in_german_fails_in_every_prose_file(checker, tmp_path):
    current = measured(
        checker, tmp_path, "", vision="**Prüfbuch**:\nThe log of checks.\n\n**Revision** (Fassung):\nA state.\n"
    )

    findings = checker.check_names(current, EMPTY)

    assert current["german_names"] == ["VISION.md: Prüfbuch"]
    assert len(findings) == 1 and "VISION.md" in findings[0] and "„Prüfbuch“" in findings[0]

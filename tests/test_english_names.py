from __future__ import annotations

import importlib.util
import json
import re
import subprocess
from pathlib import Path

import pytest
from repo_files import repo_files

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("check_english_names", ROOT / "ci" / "checks" / "check_english_names.py")
assert _spec and _spec.loader
checker = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(checker)
STEMS = checker.german(ROOT)


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.delenv("GIT_INDEX_FILE", raising=False)
    monkeypatch.chdir(tmp_path)
    checker.german.cache_clear()
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    (tmp_path / "ci").mkdir()
    (tmp_path / checker.STEMS).write_text(json.dumps({"stems": ["gebaeude", "bundesland"]}))
    baseline(tmp_path, {"held.py": 2})
    (tmp_path / "held.py").write_text("gebaeude = bundesland_id = 1\n")
    (tmp_path / "plain.py").write_text("building = 1\n")
    return tmp_path


def baseline(repo: Path, allowed: dict[str, int]) -> None:
    (repo / checker.BASELINE).write_text(json.dumps(allowed))


def test_the_word_split_reads_identifiers_not_substrings():
    def german_words(identifier: str) -> list[str]:
        return checker.german_words(identifier, STEMS)

    assert german_words("bundesland_source") == ["bundesland"]
    assert german_words("GebaeudeklasseInput") == ["gebaeudeklasse"]
    assert german_words("federal_state") == []
    assert german_words("archived_at") == []
    assert german_words("archiving_policy") == []
    assert german_words("archiv_scope") == ["archiv"]


def test_strings_comments_and_files_that_do_not_parse_count_nothing():
    stems = re.compile("gebaeude")

    assert checker.german_identifiers("x = 'gebaeude'  # gebaeude\n", stems) == 0
    assert checker.german_identifiers("gebaeude = (\n", stems) == 0
    assert checker.german_identifiers("gebaeude = gebaeude_id\n", stems) == 2


def test_no_file_gains_a_german_identifier_and_the_baseline_follows_every_cleanup():
    allowed = json.loads((ROOT / "ci" / "english_names_baseline_py.json").read_text(encoding="utf-8"))

    assert checker.compare(checker.count(ROOT, repo_files(ROOT, "*.py")), allowed) == []


def test_a_named_file_that_gains_a_german_identifier_fails(repo: Path, capsys: pytest.CaptureFixture[str]):
    (repo / "plain.py").write_text("gebaeude = 1\n")
    (repo / "held.py").write_text("gebaeude = bundesland_id = gebaeude_id = 1\n")

    assert checker.main(["plain.py", "held.py"]) == 1
    err = capsys.readouterr().err
    assert "plain.py: 1 German identifier(s), 0 allowed" in err
    assert "held.py: 3 German identifier(s), 2 allowed" in err


def test_a_named_file_is_judged_alone(repo: Path):
    (repo / "elsewhere.py").write_text("gebaeude = 1\n")

    assert checker.main(["plain.py", "held.py"]) == 0
    assert checker.main([]) == 1


@pytest.mark.parametrize("shared", checker.SHARED)
def test_a_changed_word_list_baseline_or_checker_judges_every_file(repo: Path, shared: str):
    (repo / "elsewhere.py").write_text("gebaeude = 1\n")

    assert checker.main(["plain.py", shared]) == 1


def test_a_cleanup_or_a_deleted_file_lowers_the_baseline(repo: Path, capsys: pytest.CaptureFixture[str]):
    (repo / "held.py").write_text("gebaeude = 1\n")
    assert checker.main(["held.py"]) == 1
    assert "held.py: down from 2 to 1" in capsys.readouterr().err

    (repo / "held.py").unlink()
    assert checker.main(["plain.py"]) == 1
    assert "held.py: down from 2 to 0" in capsys.readouterr().err

    assert checker.main(["--update"]) == 0
    assert json.loads((repo / checker.BASELINE).read_text()) == {}


def test_an_update_never_raises_an_entry(repo: Path):
    (repo / "held.py").write_text("gebaeude = bundesland_id = gebaeude_id = 1\n")

    assert checker.main(["--update"]) == 1
    assert json.loads((repo / checker.BASELINE).read_text()) == {"held.py": 2}

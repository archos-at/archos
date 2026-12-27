import hashlib
from pathlib import Path

import pytest
from revision_diff_eval import build
from revision_diff_eval import generator_pairs
from revision_diff_eval import golden
from revision_diff_eval import real_pairs
from revision_diff_eval import runner

COMMITTED = runner.COMMITTED


def _digests(root: Path) -> dict[str, str]:
    return {
        str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


@pytest.fixture(scope="module")
def stored() -> list[golden.Stored]:
    return golden.load(COMMITTED)


def test_the_committed_pairs_are_what_the_build_writes_today(tmp_path: Path):
    build.build_all(generator_pairs.SPECS, {generator_pairs.SOURCE: generator_pairs.plan()}, tmp_path)
    real_pairs.write_committed(tmp_path)

    assert _digests(tmp_path) == _digests(COMMITTED), "run: python -m revision_diff_eval.runner build-committed"


def test_the_committed_set_holds_changes_of_every_kind_and_guard_and_unchanged_re_exports(stored):
    changes = [change for s in stored for change in s.pair.changes]

    assert {change.kind for change in changes} == set(golden.KINDS)
    assert {change.guard for change in changes} >= set(golden.GUARDS)
    assert sum(s.pair.null for s in stored) >= 5
    assert {s.pair.labelled for s in stored} == {"written", "hand"}


def test_every_pair_asks_an_anmerkung_and_the_set_holds_every_verdict(stored):
    assert all(s.pair.marks for s in stored)
    assert {mark.verdict for s in stored for mark in s.pair.marks} == set(golden.VERDICTS)


def test_every_true_change_lies_on_the_page_and_inside_the_pair(stored):
    for s in stored:
        for change in s.pair.changes:
            x, y, w, h = change.place()
            assert 1 <= change.page <= s.pair.pages, (s.pair.name, change.id)
            assert 0 <= x and 0 <= y and x + w <= 1 and y + h <= 1, (s.pair.name, change.id)

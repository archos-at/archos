import json

import pytest
from revision_diff_eval import engines
from revision_diff_eval import golden
from revision_diff_eval import runner
from revision_diff_eval import score


@pytest.fixture(scope="module")
def stored() -> list[golden.Stored]:
    return golden.load(runner.COMMITTED)


def _recorded(name: str, stored: list[golden.Stored]) -> list[score.PairScore]:
    truth = {s.pair.name: s.pair for s in stored}
    reports = engines.recorded(runner.RECORDED, name, list(truth.values()))
    assert reports, f"re-record: runner score --record {runner.RECORDED}"
    return [score.score_pair(truth[r.pair], r) for r in reports]


@pytest.mark.parametrize("name", sorted(engines.LOCAL))
def test_the_engine_does_no_worse_on_the_committed_set_than_its_recorded_baseline(name, stored):
    now = score.totals(name, [score.score_pair(s.pair, engines.LOCAL[name](s)) for s in stored])
    scored = _recorded(name, stored)
    then = score.totals(name, scored)

    assert len(scored) == len(stored), f"re-record: runner score --record {runner.RECORDED}"
    assert now.found >= then.found
    assert now.guarded_found >= then.guarded_found
    assert now.guard_named >= then.guard_named
    assert now.placed >= then.placed
    assert now.counted_twice <= then.counted_twice
    assert now.redrawn_listed <= then.redrawn_listed
    assert now.false_places <= then.false_places
    assert now.null_false_places <= then.null_false_places
    assert now.verdicts_right >= then.verdicts_right
    assert now.silent_failures <= then.silent_failures


@pytest.mark.parametrize("name", [engines.ENGINE_COMPARE, engines.ENGINE_NOTICE])
def test_every_pair_recorded_from_dev_is_a_committed_pair_and_scores_or_says_why_not(name, stored):
    written = json.loads((runner.RECORDED / f"{name}.json").read_text())["reports"]
    scored = _recorded(name, stored)
    not_run = [p for s in scored for p in s.failed_pages if p.state == "not_run"]

    assert {r["pair"] for r in written} == {s.pair.name for s in scored}
    assert any(s.pair.null for s in scored), "the dev run holds a null pair, so a false change there is measured"
    assert score.totals(name, scored).changes > 0 or (not_run and all(page.reason for page in not_run))

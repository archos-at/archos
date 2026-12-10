import pytest
from revision_diff_eval import golden
from revision_diff_eval import score

A4 = (297.0, 210.0)


def _pair(*changes: golden.TrueChange, marks: tuple[golden.AskedMark, ...] = (), null: bool = False) -> golden.Pair:
    return golden.Pair("p", "test", "written", 1, null, "a pair", changes, marks, A4)


def _report(*places: score.Place, verdicts=None, pages=(score.PageReport(1, "aligned"),)) -> score.Report:
    return score.Report("p", "engine", pages, places, answers_marks=verdicts is not None, verdicts=verdicts or {})


FIRE = golden.TrueChange(
    "c1", 1, "value_changed", "fire_rating", "REI 60 -> REI 30", (0.50, 0.50, 0.02, 0.01), (0.50, 0.50, 0.02, 0.01)
)


def test_a_place_within_five_millimetres_finds_the_change_and_one_further_off_is_false():
    near = score.Place(1, (0.50 + 4 / 297, 0.50, 0.01, 0.01))
    far = score.Place(1, (0.50 + 20 / 297 + 0.02, 0.50, 0.01, 0.01))

    scored = score.score_pair(_pair(FIRE), _report(near, far))

    assert scored.changes[0].found
    assert scored.false_places == (far,)


def test_a_box_around_half_the_sheet_finds_the_change_but_does_not_place_it():
    scored = score.score_pair(_pair(FIRE), _report(score.Place(1, (0.0, 0.0, 0.5, 1.0))))

    assert scored.changes[0].found
    assert not scored.changes[0].placed


def test_a_change_on_another_page_is_not_found():
    scored = score.score_pair(_pair(FIRE), _report(score.Place(2, FIRE.after)))

    assert not scored.changes[0].found


def test_the_guard_counts_as_named_only_when_a_place_that_found_it_carries_it():
    named = score.score_pair(_pair(FIRE), _report(score.Place(1, FIRE.after, "fire_rating")))
    unnamed = score.score_pair(_pair(FIRE), _report(score.Place(1, FIRE.after, "dimension")))

    assert named.changes[0].guard_named
    assert unnamed.changes[0].guard_named is False


def test_verdicts_are_read_only_from_an_engine_that_answers_marks():
    mark = golden.AskedMark("a1", 1, FIRE.after, "Brandschutz anpassen", "done")
    pair = _pair(FIRE, marks=(mark,))

    asked = score.score_pair(pair, _report(verdicts={"a1": "done"}))
    unasked = score.score_pair(pair, _report())

    assert asked.verdicts == (("a1", "done", "done"),)
    assert unasked.verdicts == ()


def test_a_title_block_line_is_kept_out_of_the_drawn_changes():
    index = golden.TrueChange(
        "c2",
        1,
        "value_changed",
        None,
        "Index B -> C",
        (0.80, 0.90, 0.02, 0.01),
        (0.80, 0.90, 0.02, 0.01),
        title_block=True,
    )

    totals = score.totals("engine", [score.score_pair(_pair(FIRE, index), _report(score.Place(1, FIRE.after)))])

    assert (totals.found, totals.changes) == (1, 1)
    assert (totals.title_block_found, totals.title_block) == (0, 1)


def test_a_failed_page_without_a_reason_breaks_the_bar_that_failures_are_named():
    silent = score.PageReport(1, "fell_back")
    named = score.PageReport(1, "failed", "few_shared")

    def bar(page: score.PageReport) -> bool | None:
        scored = score.score_pair(_pair(FIRE), _report(pages=(page,)))
        return next(b for b in score.bars(score.totals("engine", [scored])) if b.name.startswith("failed")).met

    assert bar(silent) is False
    assert bar(named) is True


def test_false_places_on_a_null_pair_break_the_zero_bar_and_per_sheet_counts_every_sheet():
    pair = _pair(null=True)
    totals = score.totals("engine", [score.score_pair(pair, _report(score.Place(1, (0.1, 0.1, 0.01, 0.01))))])
    bars = {b.name: b.met for b in score.bars(totals)}

    assert totals.false_per_sheet == pytest.approx(1.0)
    assert bars["0 false changes on unchanged re-exports"] is False
    assert bars["at most 1 false change per sheet"] is True


def _bar(totals: score.Totals, name: str) -> bool | None:
    return next(b.met for b in score.bars(totals) if b.name == name)


def test_a_change_two_places_find_is_counted_twice_and_breaks_the_zero_bar():
    once = score.totals("engine", [score.score_pair(_pair(FIRE), _report(score.Place(1, FIRE.after)))])
    twice = score.totals(
        "engine",
        [score.score_pair(_pair(FIRE), _report(score.Place(1, FIRE.after), score.Place(1, (0.505, 0.50, 0.01, 0.01))))],
    )

    assert (once.counted_twice, twice.counted_twice) == (0, 1)
    assert _bar(once, "0 changes counted twice") is True
    assert _bar(twice, "0 changes counted twice") is False


def test_two_neighbouring_changes_listed_once_each_are_not_counted_twice():
    beside = (0.52 + 3 / 297, 0.50, 0.02, 0.01)
    level = golden.TrueChange("c2", 1, "value_changed", "level", "-0,02 -> -0,05", beside, beside)

    scored = score.score_pair(_pair(FIRE, level), _report(score.Place(1, FIRE.after), score.Place(1, beside)))

    assert [(c.found, c.places) for c in scored.changes] == [(True, 1), (True, 1)]


def test_one_box_around_half_the_sheet_fails_the_placement_bar():
    loose = score.totals("engine", [score.score_pair(_pair(FIRE), _report(score.Place(1, (0.0, 0.0, 0.5, 1.0))))])
    tight = score.totals("engine", [score.score_pair(_pair(FIRE), _report(score.Place(1, FIRE.after)))])

    assert _bar(loose, "placed within 10 mm ≥ 90 %") is False
    assert _bar(tight, "placed within 10 mm ≥ 90 %") is True


def test_a_redrawn_page_scores_right_only_when_it_lists_nothing():
    pair = golden.Pair("p", "test", "written", 1, False, "redrawn", page_mm=A4, redrawn=(1,))
    redrawn = (score.PageReport(1, "redrawn", "redrawn"),)

    quiet = score.totals("engine", [score.score_pair(pair, _report(pages=redrawn))])
    listed = score.totals("engine", [score.score_pair(pair, _report(score.Place(1, (0.1, 0.1, 0.01, 0.01))))])

    assert _bar(quiet, "a redrawn page lists nothing") is True
    assert _bar(quiet, "failed alignments named, never silent") is True
    assert (listed.redrawn_listed, listed.redrawn_pages) == (1, 1)
    assert _bar(listed, "a redrawn page lists nothing") is False


def test_a_truth_that_lists_a_change_on_a_redrawn_page_is_refused():
    with pytest.raises(ValueError, match="redrawn page"):
        golden.Pair("p", "test", "written", 1, False, "redrawn", (FIRE,), page_mm=A4, redrawn=(1,)).check()

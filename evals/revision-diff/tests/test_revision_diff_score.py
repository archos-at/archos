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

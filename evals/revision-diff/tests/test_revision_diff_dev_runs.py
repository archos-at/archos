from revision_diff_eval import dev_runs


def _raw(*annotations: dict, **extra) -> dict:
    return {"pair": "p", "older_id": "a", "newer_id": "b", "compare": {}, "annotations": list(annotations), **extra}


HINT = {"authorKind": "agent", "kind": "hint", "status": "proposed", "page": 1, "x": 0.1, "y": 0.1, "w": 0.1, "h": 0.1}
CHANGE_ITEM = {**HINT, "kind": "change", "status": "open"}


def test_only_the_hints_the_notice_proposed_count_as_its_answer_never_the_change_items_beside_them():
    report = dev_runs.notice(_raw(HINT, CHANGE_ITEM), pages=1)

    assert len(report.places) == 1
    assert report.pages[0].state == "aligned"


def test_a_notice_never_due_is_not_run_with_its_reason_and_one_that_ran_silent_answered_nothing():
    skipped = dev_runs.notice(_raw(notice_skipped="not linked"), pages=1)
    silent = dev_runs.notice(_raw(CHANGE_ITEM, notice_ran=True, notice_checked_at="12:00"), pages=1)

    assert (skipped.pages[0].state, skipped.pages[0].reason) == ("not_run", "not linked")
    assert silent.pages[0].state == "aligned" and silent.places == ()


def test_a_notice_with_no_recorded_outcome_is_not_scored_as_an_answer():
    unknown = dev_runs.notice(_raw(CHANGE_ITEM, notice_checked_at="12:00"), pages=1)

    assert (unknown.pages[0].state, unknown.pages[0].reason) == ("not_run", "outcome not recorded")


def test_a_cost_is_unknown_when_one_of_its_generations_has_no_price():
    rows = [{"name": "revision-visual-compare", "traceId": t, "totalCost": c} for t, c in (("a", 0.01), ("b", None))]
    raw = _raw(compare={}, langfuse=rows, langfuse_checked=True)

    assert dev_runs.compare(raw).cost_usd is None
    assert dev_runs.compare(_raw(langfuse=[], langfuse_checked=True)).cost_usd == 0.0

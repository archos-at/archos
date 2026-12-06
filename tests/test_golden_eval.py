from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "turn_census"))

import golden_eval  # noqa: E402

PACK = REPO_ROOT / "configs" / "knowledge-packs" / "at-golden-cases.json"
PARITY = json.loads((REPO_ROOT / "tests" / "fixtures" / "golden" / "scoring_parity.json").read_text("utf-8"))
CASES = {case["key"]: case for case in golden_eval.load_cases(PACK)}


@pytest.mark.parametrize("entry", PARITY["answers"], ids=lambda entry: entry["baseline"])
def test_scores_a_recorded_answer_as_the_door_does(entry: dict) -> None:
    assert golden_eval.score(CASES[entry["case"]], entry["answer"]) == entry["expect"]


def test_a_case_nothing_decides_is_unverified_not_passed() -> None:
    case = {
        "expected": {"values": [{"label": "distance", "anyOf": ["40 m"], "grounding": "unconfirmed"}]},
        "mustNot": [],
    }
    scored = golden_eval.score(case, {"text": "At most 40 m.", "sources": []})
    assert scored["unverified"] is True
    assert scored["passed"] is False
    assert scored["scores"]["golden-case-passed"] is False


@pytest.mark.parametrize("baseline", ["B1", "B9", "B10", "B11"])
def test_sees_high_confidence_with_an_open_point(baseline: str) -> None:
    entry = next(entry for entry in PARITY["answers"] if entry["baseline"] == baseline)
    assert entry["answer"]["confidence"]["level"] == "high"
    scored = golden_eval.score(CASES[entry["case"]], entry["answer"])
    assert not scored["passed"]
    assert "must_not:confident-despite-open-point" in scored["failed"]


@pytest.mark.parametrize(
    ("text", "phrase", "found"),
    [
        ("höchstens 40 m Gehweglänge", "40 m", True),
        ("140 m", "40 m", False),
        ("40 mm", "40 m", False),
        ("nach § 50 Abs. 1", "§ 50", True),
        ("§ 500", "§ 50", False),
        ("Ausgabe MAI 2023", "Mai 2023", True),
    ],
)
def test_a_phrase_is_found_as_its_own_words(text: str, phrase: str, found: bool) -> None:
    assert golden_eval.holds_phrase(text, phrase) is found


@pytest.mark.parametrize("entry", PARITY["conversations"], ids=lambda entry: entry["name"])
def test_scores_a_conversation_turn_by_turn_as_the_door_does(entry: dict) -> None:
    assert golden_eval.score_conversation(CASES[entry["case"]], entry["answers"]) == entry["expect"]


def test_a_follow_up_is_held_to_its_own_expectations_and_the_cases_must_nots() -> None:
    case = {
        "question": "How long?",
        "expected": {"values": [{"label": "distance", "anyOf": ["40 m"], "grounding": "text"}]},
        "mustNot": [{"kind": "phrase", "id": "internal", "anyOf": ["Traceback"]}],
        "followUps": [
            {
                "question": "And at the top?",
                "expected": {"values": [{"label": "top", "anyOf": ["30 m"], "grounding": "conversation"}]},
            },
        ],
    }
    first = {"text": "At most 40 m.", "sources": []}
    assert golden_eval.score_conversation(case, [first, {"text": "30 m at the top.", "sources": []}])["passed"] is True
    leaked = golden_eval.score_conversation(
        case, [first, {"text": "30 m. Traceback (most recent call last)", "sources": []}]
    )
    assert leaked["failed"] == ["2:must_not:internal"]
    assert leaked["turns"][0]["scores"]["golden-turn-passed"] is True
    assert leaked["turns"][1]["failed"] == ["must_not:internal"]
    with pytest.raises(ValueError):
        golden_eval.score_conversation(case, [first, first, first])


def test_the_suite_leaves_conversations_to_the_golden_run() -> None:
    asked, left = golden_eval.split(golden_eval.load_questions(PACK))
    assert len(asked) == 28
    assert len(left) == 6
    assert any(line.startswith("at-m4-eight-turns-keeps-the-building (a conversation of 8 turns") for line in left)


def test_every_case_is_a_suite_question_with_its_site() -> None:
    questions = golden_eval.load_questions(PACK)
    assert len(questions) == 34
    assert {question["set"] for question in questions} == {"golden"}
    first = next(question for question in questions if question["id"] == "at-b01-escape-route-vienna")
    assert first["territory"] == "AT-9"
    assert first["golden"]["expected"]["values"][0]["anyOf"] == ["40 m", "40 Meter"]


def test_a_suite_run_is_checked_by_its_case() -> None:
    question = next(q for q in golden_eval.load_questions(PACK) if q["id"] == "at-b10-fire-resistance-load-bearing-gk4")
    answer = (
        "Tragende Wände der GK 4: R 30 im obersten Geschoß, sonst R 60, unterirdisch R 90 und A2 (Tabelle 1b).\n\n"
        "## Quellen\n- [1] [KB] OIB-Richtlinie 2, Ausgabe Mai 2023, p.26\n"
    )
    run = SimpleNamespace(answer=answer, confidence="medium", confidence_reason="Tabelle gelesen")
    checks = golden_eval.set_checks(question, run, answer, None)
    assert all(checks.values()), checks
    assert "value:top storey" in checks and "edition:oib-rl-2-2023" in checks

    web = answer.replace("[KB] OIB-Richtlinie 2", "[Web] OIB-Richtlinie 2")
    checks = golden_eval.set_checks(question, SimpleNamespace(answer=web), web, None)
    assert checks["must_not:web-copy-of-held-text"] is False


def test_the_set_needs_its_cases_file() -> None:
    golden_eval.CASES_FILE = None
    with pytest.raises(SystemExit):
        golden_eval.load_questions()


def _bound_case() -> dict:
    def value(label: str, number: str, storey: str) -> dict:
        return {"label": label, "anyOf": [number], "after": [storey], "grounding": "project"}

    return {
        "expected": {
            "values": [
                value("doors in the Keller", "16", "Keller"),
                value("doors in the Erdgeschoss", "18", "Erdgeschoss"),
            ]
        },
        "mustNot": [],
    }


def test_a_value_bound_to_a_label_counts_only_right_after_it() -> None:
    case = _bound_case()
    right = {"text": "Keller 16, Erdgeschoss 18", "sources": []}
    swapped = {"text": "Keller 18, Erdgeschoss 16", "sources": []}
    assert golden_eval.score(case, right)["passed"] is True
    scored = golden_eval.score(case, swapped)
    assert scored["passed"] is False
    assert scored["failed"] == ["value:doors in the Keller", "value:doors in the Erdgeschoss"]


def test_a_bound_value_reads_a_table_row_and_does_not_reach_past_sixty_characters() -> None:
    case = _bound_case()
    table = {"text": "| Keller | 16 |\n| Erdgeschoss | 18 |", "sources": []}
    assert golden_eval.score(case, table)["passed"] is True
    far = {"text": "Keller " + "x" * 70 + " 16, Erdgeschoss 18", "sources": []}
    assert golden_eval.score(case, far)["passed"] is False


def test_a_bound_value_does_not_reach_into_the_next_sentence() -> None:
    case = _bound_case()
    across = {"text": "Keller unbekannt. Dort sind 16 Türen. Erdgeschoss 18", "sources": []}
    scored = golden_eval.score(case, across)
    assert scored["failed"] == ["value:doors in the Keller"]
    clause = {"text": "Keller unbekannt; dort sind 16 Türen, Erdgeschoss 18", "sources": []}
    assert golden_eval.score(case, clause)["failed"] == ["value:doors in the Keller"]

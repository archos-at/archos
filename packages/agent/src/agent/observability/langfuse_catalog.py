from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from typing import Any

from agent.common.licensed_text import LICENSED_TRACE_TAG
from agent.common.residency import QUALITY_EVALUATION_TAG

REVIEW_QUEUE_NAME = "answer-review"


@dataclass(frozen=True)
class QueueDefinition:
    name: str
    description: str
    score_names: tuple[str, ...]


@dataclass(frozen=True)
class JudgeDefinition:
    name: str
    description: str
    prompt: str
    variables: dict[str, tuple[str, str | None]] = field(default_factory=dict)


@dataclass(frozen=True)
class RuleDefinition:
    name: str
    judge_names: tuple[str, ...]
    sampling: float
    filter: list[dict[str, Any]]


QUEUES: tuple[QueueDefinition, ...] = (
    QueueDefinition(
        name=REVIEW_QUEUE_NAME,
        description=(
            "Answers an asker marked not helpful. A domain reviewer reads the question, the answer and its "
            "sources and records whether the substance and the sources were right."
        ),
        score_names=("review-correctness", "review-sources"),
    ),
)

_QUESTION = ("input", "$.text")
_ANSWER = ("output", None)

JUDGES: tuple[JudgeDefinition, ...] = (
    JudgeDefinition(
        name="judge-answers-question",
        description="How directly the answer addresses the question.",
        prompt=(
            "You review answers an assistant gave Austrian architects and planners about building regulations "
            "(OIB-Richtlinien, Bauordnungen). Question and answer are in German.\n\n"
            "Question:\n{{question}}\n\nAnswer:\n{{answer}}\n\n"
            "Score from 0 to 1 how directly the answer addresses what was asked: 1 when it answers the question "
            "itself first, 0.5 when the answer is there but buried or partial, 0 when it answers a different "
            "question or only describes where to look."
        ),
        variables={"question": _QUESTION, "answer": _ANSWER},
    ),
    JudgeDefinition(
        name="judge-uncited-claims",
        description="Normative requirements stated without a citation.",
        prompt=(
            "You review answers about Austrian building regulations. Citations are written as [1], [2] and so on.\n\n"
            "Answer:\n{{answer}}\n\n"
            "Return true when the answer states a normative requirement (a limit, a duty, a permitted value, a "
            "classification) without a [N] citation in the same sentence or the sentence before. Return false "
            "when every such requirement is cited, or the answer states none."
        ),
        variables={"answer": _ANSWER},
    ),
    JudgeDefinition(
        name="judge-clarity",
        description="Whether a planner could act on the answer as written.",
        prompt=(
            "You review answers an assistant gave architects and planners. The answer is in German.\n\n"
            "Question:\n{{question}}\n\nAnswer:\n{{answer}}\n\n"
            "Classify the answer as clear (a planner can act on it as written), partly_clear (the result is "
            "there but needs rereading or interpretation) or unclear (a planner could not act on it)."
        ),
        variables={"question": _QUESTION, "answer": _ANSWER},
    ),
)


def judge_rules(residency_on: bool) -> tuple[RuleDefinition, ...]:
    conditions: list[dict[str, Any]] = [
        {"type": "stringOptions", "column": "traceName", "operator": "any of", "value": ["chat-turn"]},
        {"type": "boolean", "column": "isRootObservation", "operator": "=", "value": True},
        {"type": "arrayOptions", "column": "tags", "operator": "any of", "value": ["outcome:answered"]},
        {"type": "arrayOptions", "column": "tags", "operator": "none of", "value": [LICENSED_TRACE_TAG]},
    ]
    if residency_on:
        conditions.append(
            {"type": "arrayOptions", "column": "tags", "operator": "any of", "value": [QUALITY_EVALUATION_TAG]}
        )
    return (
        RuleDefinition(
            name="chat-turn-judges",
            judge_names=tuple(judge.name for judge in JUDGES),
            sampling=0.2,
            filter=conditions,
        ),
    )


GOLDEN_DATASET_NAME = "golden-questions"
GOLDEN_QUESTIONS_PATH = Path("tests/fixtures/derivation/loop_eval_questions.yaml")

_EXPECTATION_KEYS = ("family", "clause", "paragraph", "kind", "kind_also", "expect")


def golden_dataset_items(repo_root: Path) -> list[dict[str, Any]]:
    import yaml

    document = yaml.safe_load((repo_root / GOLDEN_QUESTIONS_PATH).read_text(encoding="utf-8"))
    items = []
    for question in document.get("questions") or []:
        expected = {key: question[key] for key in _EXPECTATION_KEYS if question.get(key) is not None}
        items.append(
            {
                "id": f"golden-{question['id']}",
                "input": {"text": " ".join(str(question["question"]).split())},
                "expected_output": expected or None,
                "metadata": {"question_id": question["id"], "suite": question.get("suite")},
            }
        )
    return items

from __future__ import annotations

TURN_BUDGET_OPEN = "\n\n[turn budget: "


def _thousands(tokens: int) -> str:
    return f"{round(tokens / 1000)}k"


def turn_budget_line(*, calls_used: int, max_calls: int, input_spent: int, max_input: int) -> str:
    spent = [
        *([f"{calls_used} of {max_calls} tool calls used"] if max_calls > 0 else []),
        *([f"{_thousands(input_spent)} of {_thousands(max_input)} input tokens spent"] if max_input > 0 else []),
    ]
    if not spent:
        return ""
    stop = "When either runs out, tools stop running and the turn ends with your answer."
    return f"{TURN_BUDGET_OPEN}{', '.join(spent)}. {stop}]"


def without_turn_budget(text: str) -> str:
    head, found, tail = text.rpartition(TURN_BUDGET_OPEN)
    return head if found and tail.endswith("]") and "\n" not in tail else text

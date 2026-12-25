import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import get_args

from pydantic import BaseModel

OUT_PATH = Path(__file__).resolve().parents[2] / "apps" / "workspace" / "bff" / "agent-host-contract.generated.ts"

DEPLOY_OVERRIDES = ("CHAT_TURN_DEADLINE_SECONDS",)

TURN_RECORD = "`apps/agent-host/src/agent_host/turn_record.py`"


def _forbids_extra(annotation: object) -> bool:
    return (
        isinstance(annotation, type)
        and issubclass(annotation, BaseModel)
        and annotation.model_config.get("extra") == "forbid"
    )


def _strict_records(model: type[BaseModel]) -> dict[str, list[str]]:
    return {
        name: list(member.model_fields)
        for name, field in model.model_fields.items()
        for member in (field.annotation, *get_args(field.annotation))
        if _forbids_extra(member)
    }


def _request_contract() -> tuple[tuple[str, object, str], ...]:
    from agent_host.chat_turn import TURN_DEADLINE_SECONDS

    return (
        (
            "CHAT_TURN_DEADLINE_SECONDS",
            TURN_DEADLINE_SECONDS,
            "The seconds a chat turn runs before the socket ends it, where the deploy sets no "
            "`CHAT_TURN_DEADLINE_SECONDS`: `TURN_DEADLINE_SECONDS` in `apps/agent-host/src/agent_host/chat_turn.py`.",
        ),
    )


def _turn_contract() -> tuple[tuple[str, object, str], ...]:
    from agent_host.turn_record import MAX_STEP_FRAMES
    from agent_host.turn_record import MAX_STEP_ROWS
    from agent_host.turn_record import STEP_CUSTOM_NAMES
    from agent_host.turn_record import STEP_FRAME_TYPES

    return (
        (
            "STEP_FRAME_TYPES",
            sorted(STEP_FRAME_TYPES),
            f"The frame types the agent host hands over as a turn's steps: `STEP_FRAME_TYPES` in {TURN_RECORD}.",
        ),
        (
            "STEP_CUSTOM_NAMES",
            sorted(STEP_CUSTOM_NAMES),
            f"The `CUSTOM` frame names it hands over as steps too: `STEP_CUSTOM_NAMES` in {TURN_RECORD}.",
        ),
        (
            "MAX_STEP_ROWS",
            MAX_STEP_ROWS,
            f"The most step rows the agent host keeps of one turn: `MAX_STEP_ROWS` in {TURN_RECORD}.",
        ),
        (
            "MAX_STEP_FRAMES",
            MAX_STEP_FRAMES,
            f"The most step frames it hands over for one turn: `MAX_STEP_FRAMES` in {TURN_RECORD}.",
        ),
    )


def _run_contract() -> tuple[tuple[str, object, str], ...]:
    from agent.tools.workspace.client import RUN_PROPOSAL_CAP

    return (
        (
            "RUN_PROPOSAL_CAP",
            RUN_PROPOSAL_CAP,
            "The most proposals one script run files, the agent's and an MCP client's alike: `RUN_PROPOSAL_CAP` in "
            "`packages/agent/src/agent/tools/workspace/client.py`.",
        ),
    )


def contract() -> tuple[tuple[str, object, str], ...]:
    return _request_contract() + _turn_contract() + _run_contract()


def render(entries: tuple[tuple[str, object, str], ...]) -> str:
    blocks = [
        "// AUTO-GENERATED from the Python sources named below — do not edit; "
        "run `uv run python scripts/generate/agent_host_contract.py`"
    ]
    for name, value, doc in entries:
        blocks.append(f"/** {doc} */\nexport const {name} = {json.dumps(value, ensure_ascii=False)} as const")
    return "\n\n".join(blocks) + "\n"


def _start_again_without(overrides: set[str]) -> None:
    kept = {name: value for name, value in os.environ.items() if name not in overrides}
    os.execve(sys.executable, [sys.executable, __file__], kept)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=f"Regenerate {OUT_PATH.relative_to(OUT_PATH.parents[4])} from the agent host's Python sources."
    )
    parser.parse_args(argv)
    if overrides := os.environ.keys() & set(DEPLOY_OVERRIDES):
        _start_again_without(overrides)
    OUT_PATH.write_text(render(contract()), encoding="utf-8", newline="\n")
    print(f"Wrote the agent host contract to {OUT_PATH}")


if __name__ == "__main__":
    main()

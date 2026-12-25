import argparse
import importlib.metadata
import json
import sys
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TS_PATH = ROOT / "apps" / "workspace" / "shared" / "agent-tools.generated.ts"
DECLARATIONS = (
    "`declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`)"
)


def load_declarations():
    for entry_point in importlib.metadata.entry_points(group="nat.plugins"):
        entry_point.load()
    from agent.common.tool_declaration import live_declarations

    return live_declarations()


def step_kinds(declarations) -> dict[str, str]:
    kinds: dict[str, str] = {}
    for declaration in declarations:
        named = declaration.members or (declaration,)
        for tool in named:
            if tool.step is None:
                continue
            known = kinds.get(tool.name)
            if known is not None and known != tool.step:
                raise SystemExit(f"{tool.name} is declared with two step kinds: {known}, {tool.step}")
            kinds[tool.name] = tool.step
    return dict(sorted(kinds.items()))


def status_keys(declarations) -> list[str]:
    from agent.common.door_operations import DOOR_OPERATIONS

    keys = {tool.status for declaration in declarations for tool in (declaration, *declaration.members)}
    keys |= {member.status for member in DOOR_OPERATIONS.values()}
    return sorted(key for key in keys if key is not None)


def render_ts(declarations) -> str:
    return (
        "// AUTO-GENERATED from the Python sources named below — do not edit; "
        "run `uv run python scripts/generate/tool_declarations.py`\n\n"
        f"/** The step kind (`thinking.stepName.<kind>`) of each tool the agent binds, by the basename the turn "
        f"records: {DECLARATIONS}. */\n"
        "export const TOOL_STEP_KINDS: Readonly<Record<string, string>> = "
        f"{json.dumps(step_kinds(declarations), indent=2)}\n\n"
        f"/** The action status keys a tool call is phrased with (`thinking.turnStatus.<key>`): {DECLARATIONS}. */\n"
        f"export const TOOL_STATUS_KEYS = {json.dumps(status_keys(declarations), indent=2)} as const\n"
    )


def write() -> None:
    sys.path.insert(0, str(ROOT / "scripts" / "checkout"))
    from venv_state import require_current

    require_current()
    from agent.common.tool_declaration import INDEX_PATH
    from agent.common.tool_declaration import render_index

    declarations = load_declarations()
    fresh = INDEX_PATH.with_name(f".{INDEX_PATH.name}")
    fresh.write_text(render_index(declarations), encoding="utf-8", newline="\n")
    fresh.replace(INDEX_PATH)
    TS_PATH.write_text(render_ts(declarations), encoding="utf-8", newline="\n")
    written = f"{INDEX_PATH.relative_to(ROOT)} and {TS_PATH.relative_to(ROOT)}"
    print(f"Wrote {len(declarations)} tool declarations to {written}")


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Regenerate the tool declaration index and the UI's step kinds from each tool's declaration."
    )
    parser.add_argument(
        "paths",
        nargs="*",
        help="Write only if a declaration is built from one of these files; always when none is named.",
    )
    paths = parser.parse_args(argv).paths
    sys.path.insert(0, str(ROOT / "ci" / "checks"))
    from declaration_inputs import feeding

    if feeding(ROOT, paths) == []:
        print("No tool declaration is built from these files.")
        return
    write()


if __name__ == "__main__":
    main()

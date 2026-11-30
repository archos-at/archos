from __future__ import annotations

from ..documents.draft_store import DRAFT_ROOT

EXECUTE_DESCRIPTION = (
    "Runs a JavaScript or TypeScript module you write in a sandbox with no network, and keeps the files it "
    "writes. Use it to calculate exactly, to work over documents and other tools' results, and to make real "
    "files (Word, Excel, PowerPoint, PDF, charts). Read the `execute` skill first: what a run can import and "
    "how data gets in and files get out. `code` is "
    "`export default async function () { … }`; its return value comes back as `value` and must be plain JSON. "
    f"{DRAFT_ROOT} is /workspace/ inside the run; `documents` named here appear read-only under "
    "/workspace/in/ (the report names each path). `data` takes the references other tools name on their "
    "'Data for execute:' line (e.g. [\"r3\"]) and puts each result, exact and with its provenance, read-only at "
    "/workspace/in/<tool>-<ref>.json: compute on that instead of typing figures into the code. "
    f"Files written under /workspace/ are kept in {DRAFT_ROOT}. Errors come back on stderr: fix and run again, "
    "at most three times per file."
)


def tools_sentence(names: list[str]) -> str:
    return (
        f' A run may call {", ".join(names)}: `import tools from "agent-tools"`; `await tools.<name>(args)` '
        "(direct-call args) returns `{ text, data }`, data being what execute(data=[...]) reads "
        "({ result, provenance, rows }) or null; a refusal throws. For fan-out over many items, or chains needing "
        "only the last answer's data, not your judgement; a single look-up is a direct call. A write is only "
        "proposed, so a step needing an earlier write's effect is a direct call next turn. At most 50 calls."
    )


def execute_description(names: list[str]) -> str:
    return EXECUTE_DESCRIPTION + (tools_sentence(names) if names else "")

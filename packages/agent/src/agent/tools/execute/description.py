from __future__ import annotations

from typing import Any

from ..documents.draft_store import DRAFT_ROOT
from .declarations import declarations

EXECUTE_DESCRIPTION = (
    "Runs a JavaScript or TypeScript module you write in a sandbox with no network, and keeps the files it "
    "writes. Use it to calculate exactly, to work over documents and other tools' results, and to make real "
    "files (Word, Excel, PowerPoint, PDF, charts). Read the `execute` skill first: what a run can import and "
    "how data gets in and files get out. `code` is "
    "`export default async function () { … }`; its return value comes back as `value` and must be plain JSON. "
    f"{DRAFT_ROOT} is /workspace/ inside the run; `documents` named here appear read-only under "
    "/workspace/in/ (the report names each path). `data` takes what a tool result names for execute: a "
    'reference (e.g. ["r3"]) or a /large_tool_results/ path; each result, exact and with its provenance, is '
    "put read-only under /workspace/in/: compute on that instead of typing figures into the code. "
    "A skill whose files you read this turn is read-only at /workspace/skills/<name>/ inside the run: "
    '`import x from "/workspace/skills/<name>/scripts/x.js"`, or readFile any file of it. '
    "Every run holds the design system its files take their look from, read-only at /workspace/design/ "
    "(README.md the rules, design.json the colours, type and page, fonts/, build/ compiled for each format, "
    "manifest.json its locale); the report names it. "
    f"Files written under /workspace/ are kept in {DRAFT_ROOT}. Errors come back on stderr: fix and run again, "
    "at most three times per file."
)


def tools_sentence(tools: list[Any]) -> str:
    return (
        ' A run calls the other tools over RPC: `import tools from "agent-tools"`, then '
        "`await tools.<name>(args)` with the same arguments as a direct call; it returns `{ text, data }` "
        "(`text` what the direct call returns, `data` what execute(data=[...]) would read, or null) and throws on "
        "a refusal or a failed call, which the script may catch. Write one program instead of calling tools one by "
        "one when the answer needs more than two calls, dependent or independent: several look-ups, the same "
        "question for several states or editions, a comparison, fan-out over many items. One look-up is a direct "
        "call. You see only the return value, the logs and the run's report: return what you will read or quote "
        "(the passages' text with their ids, not only your summary of them). Every passage a call "
        "finds is registered as a source exactly as after a direct call, and the report lists their ids to "
        "cite. A write is only proposed, so a step needing an earlier write's effect is a direct call next turn. "
        "At most 50 calls per run. A run calls only the tools declared here, never the file tools (read_file, ls, "
        "grep, glob): read a file before the run, or hand it in with `documents` or `data`. "
        "The tools, as TypeScript:\n" + declarations(tools)
    )


def execute_description(tools: list[Any]) -> str:
    return EXECUTE_DESCRIPTION + (tools_sentence(tools) if tools else "")

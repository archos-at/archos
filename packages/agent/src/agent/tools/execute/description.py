from __future__ import annotations

from typing import Any

from ..documents.draft_store import DRAFT_ROOT

EXECUTE_DESCRIPTION = (
    "Runs a JavaScript or TypeScript module you write in a sandbox with no network, and keeps the files it "
    "writes. Use it to calculate exactly, to work over documents and other tools' results, and to make real "
    "files (Word, Excel, PowerPoint, PDF, charts). Read the `making-files` skill before a file (what a run can import, "
    "how data gets in and files get out) and `code-mode` before work over many calls. `code` is "
    "`export default async function () { … }`; its return value comes back as `value` and must be plain JSON. "
    f"{DRAFT_ROOT} is /workspace/ inside the run; `documents` named here appear read-only under "
    "/workspace/in/ (the report names each path and version); a name may end in `@v3` or `@<version id>` for that "
    "version, else the current one is read. `data` takes what a tool result names for execute: a "
    'reference (e.g. ["r3"]) or a /large_tool_results/ path; each result, exact and with its provenance, is '
    "put read-only under /workspace/in/: compute on that instead of typing figures into the code. "
    "A skill whose files you read this turn is read-only at /workspace/skills/<name>/ inside the run: "
    '`import x from "/workspace/skills/<name>/scripts/x.js"`, or readFile any file of it. '
    "The office's design (fonts, colours, templates) is read-only at /workspace/design/: read its README.md. "
    f"Files written under /workspace/ are kept in {DRAFT_ROOT}. Errors come back on stderr: fix and run again, "
    "at most three times per file."
)


def tools_sentence(tools: list[Any]) -> str:
    names = ", ".join(sorted(tool.name for tool in tools))
    return (
        ' A run calls the other tools over RPC: `import tools from "agent-tools"`, then '
        "`await tools.<name>(args)` with the name and arguments of a direct call, as your tool list declares them; "
        "it returns `{ text, data }` "
        "(`text` what the direct call returns, `data` what execute(data=[...]) would read, or null) and throws on "
        "a refusal or a failed call, which the script may catch. A run is for chains where one result feeds the "
        "next call, for fan-out over many items (the same question for several Länder or editions), and for "
        "filtering or computing over large results; independent look-ups are parallel direct calls. You see only "
        "the return value, the logs and the run's report: return what you will read or quote "
        "(the passages' text with their ids, not only your summary of them). Every passage a call "
        "finds is registered as a source exactly as after a direct call, and the report lists their ids to "
        "cite. A write acts as its tool says: a proposal changes nothing until the person accepts it, so a step "
        "that needs its effect waits for the next turn. "
        "A run is code mode: an operation or value describe-operation marks as code mode only (it names script-run) "
        "runs here through call_operation, never as a direct call. "
        "At most 50 calls per run. A run calls only the tools named here, never the file tools (read_file, ls, "
        "grep, glob): read a file before the run, or hand it in with `documents` or `data`. "
        f"The tools a run can call: {names}."
    )


def execute_description(tools: list[Any]) -> str:
    return EXECUTE_DESCRIPTION + (tools_sentence(tools) if tools else "")

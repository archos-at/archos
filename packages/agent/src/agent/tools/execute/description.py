from __future__ import annotations

from typing import Any

from ..documents.draft_store import DRAFT_ROOT
from ..workspace.client import RUN_PROPOSAL_CAP
from .shown import MAX_VALUE_BACK

EXECUTE_DESCRIPTION = (
    "Runs a JavaScript or TypeScript module you write in a sandbox with no network, and keeps the files it "
    "writes. Use it to calculate exactly, to work over documents and other tools' results, and to make real "
    "files (Word, Excel, PowerPoint, PDF, charts). Read the `making-files` skill before a file (what a run can import, "
    "how data gets in and files get out); a run without a file needs no skill. `code` is "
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


ASK_SIDE_BY_SIDE = """\
import tools from "agent-tools"
export default async () => {
  const asked = [["<operation>", { /* its input */ }], ["<operation>", { /* its input */ }]]
  const answers = await Promise.allSettled(asked.map(([name, input]) => tools.call_operation({ name, input })))
  return answers.map((answer) => answer.value?.text ?? answer.reason.message)
}"""


def tools_sentence(tools: list[Any]) -> str:
    names = ", ".join(sorted(tool.name for tool in tools))
    return (
        " A run calls the other tools, `await tools.<name>(args)` with the name and arguments of a direct call:\n\n"
        f"{ASK_SIDE_BY_SIDE}\n\n"
        "A call resolves to `{ text, data }` (`text` what the direct call returns, `data` what execute(data=[...]) "
        "would read, or null) and throws its reason on a refusal or a failed call; the report lists every one.\n"
        "- Use a run when one result feeds the next call, for the same question over many items, and to filter or "
        "compute over large results. A few independent look-ups are parallel direct calls.\n"
        "- Put everything you already know you need into one run, side by side, instead of a run per item. What an "
        "earlier answer in this conversation holds, you have: do not ask for it again.\n"
        "- You see only the return value, the logs and the run's report. Return what you will read or quote as the "
        "call gave it, the passage with its id: no slice of a text, and no filter for lines with a word you expect, "
        "because a number and the words it belongs to often stand on different lines. The value has room for about "
        f"{MAX_VALUE_BACK:,} characters, shared between its texts; a text that is cut says so and where it goes on.\n"
        "- Every passage a call finds is registered as a source exactly as after a direct call, and the report lists "
        "their ids to cite.\n"
        "- A write acts as its tool says: a proposal changes nothing until the person accepts it, so a step "
        "that needs its effect waits for the next turn.\n"
        "- A run is code mode: an operation or value describe-operation marks as code mode only (it names script-run) "
        "runs here through call_operation, never as a direct call.\n"
        f"- At most 50 calls per run, and {RUN_PROPOSAL_CAP} proposals: a call that would file one more is refused "
        "and proposes nothing. A run calls only the tools named here, never the file tools (read_file, ls, "
        "grep, glob): read a file before the run, or hand it in with `documents` or `data`.\n"
        f"The tools a run can call: {names}."
    )


def execute_description(tools: list[Any]) -> str:
    return EXECUTE_DESCRIPTION + (tools_sentence(tools) if tools else "")

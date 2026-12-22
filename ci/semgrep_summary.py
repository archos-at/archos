#!/usr/bin/env python3

from __future__ import annotations

import collections
import json
import sys
from pathlib import Path

SHOWN = 50

REMEDIES = {
    "detect-non-literal-regexp": "Escape the text, bound every wildcard that can match twice (`.{1,300}?`), "
    "and run half a million characters through it in the spec. Then put `// nosemgrep: <the full rule id>` and the "
    "reason above the call.",
    "wildcard-postmessage-configuration": "Send to an HTML view through `sendToView` "
    "(apps/workspace/ui/features/html-views/html-view-frame.tsx). Anywhere else name the target origin.",
    "avoid-sqlalchemy-text": "Bind every value as a parameter; only names from the module's own constants may be "
    "in the text. Then `# nosemgrep: <the full rule id>` above the call.",
}


def summary(results: list[dict], scope: str) -> str:
    lines = ["## Semgrep SAST", "", f"**{len(results)} finding(s)**: {scope}.", ""]
    if not results:
        return "\n".join(lines)
    severities = collections.Counter(r.get("extra", {}).get("severity", "INFO") for r in results)
    lines += ["| Severity | Count |", "|---|---|"]
    lines += [f"| {s} | {severities[s]} |" for s in ("ERROR", "WARNING", "INFO") if severities.get(s)]
    lines += ["", "| Rule | File | Line |", "|---|---|---|"]
    for r in results[:SHOWN]:
        rule = r.get("check_id", "").split(".")[-1]
        lines.append(f"| `{rule}` | {r.get('path', '')} | {r.get('start', {}).get('line', '')} |")
    found = {r.get("check_id", "").split(".")[-1] for r in results}
    lines += [f"\n`{rule}`: {remedy}" for rule, remedy in REMEDIES.items() if rule in found]
    if len(results) > SHOWN:
        lines += ["", f"...and {len(results) - SHOWN} more in the job log."]
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    report = Path(argv[0])
    if not report.exists():
        print("## Semgrep SAST\n\nNo JSON output produced.")
        return 0
    print(summary(json.loads(report.read_text()).get("results", []), argv[1] if len(argv) > 1 else "findings"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

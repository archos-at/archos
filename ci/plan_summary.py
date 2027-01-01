from __future__ import annotations

import json
import os
import sys

TIER_ORDER = ("backend", "workspace", "site", "cms", "infra", "packages", "files", "files_memory", "runner_e2e", "sast")


def _short(sha: str) -> str:
    return f"`{sha[:12]}`" if sha else "none"


def _light_run(env: dict[str, str], *, backend: bool) -> list[str]:
    lines = [
        f"**Light run** ({env.get('DEPTH_REASON')}). The local stacks, browser tests, runner and "
        "building-model packages, engine tests, memory check and full backend suite run on a promotion "
        "and each night.",
        "",
    ]
    if env.get("EVENT") == "pull_request":
        lines += [
            "Add the label `ci:full` to start a run of all of it, the image builds and the infra preview "
            "here (a private repository builds images only after a push).",
            "",
        ]
    if keep := json.loads(env.get("KEEP") or "[]"):
        lines += [f"Runs here anyway, as the change touches its tests: {', '.join(keep)}.", ""]
    if backend and env.get("PY_MODE") == "full":
        lines += [
            "**Not the whole backend suite:** testmon cannot see all of this change. The tests it selects, "
            "those naming a changed file and the agent host's suite run here; the full suite runs on a promotion.",
            "",
        ]
    return lines


def render(env: dict[str, str]) -> str:
    event = env.get("EVENT", "")
    reused = env.get("REUSED") == "true"
    tiers = json.loads(env.get("TIERS") or "{}")
    touched = json.loads(env.get("TOUCHED") or "{}")
    build = {entry["name"] for entry in json.loads(env.get("BUILD") or "[]")}
    images = json.loads(env.get("IMAGES") or "[]")
    pins = json.loads(env.get("PINS") or "[]")

    lines = ["## Plan", ""]
    if env.get("DEPTH") == "light":
        lines += _light_run(env, backend=tiers.get("backend") == "true")
    if event == "pull_request":
        base = _short(env.get("BASE", ""))
        lines.append(f"Diffed against the pull request's base, {base}. What passed on the same files is not run again.")
    else:
        reason = env.get("BASE_REASON") or "no reason recorded"
        lines.append(f"Diffed against {_short(env.get('BASE', ''))}: {reason}.")
    lines.append("")

    if reused:
        lines.append(
            "**Reused.** The pull request passed on this exact tree, "
            "so only the whole isolation suite and the jobs that read no record run."
        )
    else:
        lines += ["| Tier | Runs |", "|---|---|"]
        for tier in TIER_ORDER:
            skipped = "passed before on these files" if touched.get(tier) == "true" else "not touched"
            lines.append(f"| {tier} | {'yes' if tiers.get(tier) == 'true' else skipped} |")
    lines.append("")

    if images:
        verb = "build (pushes nothing)" if event == "pull_request" else "build and push"
        lines += ["| Image | Content tag | This run |", "|---|---|---|"]
        for entry in images:
            action = verb if entry["name"] in build else "nothing to build"
            lines.append(f"| {entry['name']} | `inputs-{entry['hash']}` | {action} |")
        lines.append("")

    lines.append(
        "Image pins added or moved, scanned by trivy: " + (", ".join(f"`{pin}`" for pin in pins) if pins else "none.")
    )
    return "\n".join(lines) + "\n"


def main() -> int:
    sys.stdout.write(render(dict(os.environ)))
    return 0


if __name__ == "__main__":
    sys.exit(main())

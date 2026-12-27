from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"

COMMANDS = {
    "checkout.sh": "task setup, every pre-commit hook",
    "cloud-setup.sh": "pasted into the cloud environment's settings: moving it stops every session from starting",
    "qdrant-test-server.sh": "CI's Python jobs",
    "rls-test-db.sh": "task db:test:rls, and named by applied migrations",
}


def _tracked(directory: Path) -> list[Path]:
    listed = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", str(directory)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    return [ROOT / line for line in listed.stdout.splitlines() if (ROOT / line).exists()]


def test_only_the_shell_commands_sit_at_the_top() -> None:
    top = {path.name for path in _tracked(SCRIPTS) if path.parent == SCRIPTS}
    folders = sorted({path.relative_to(SCRIPTS).parts[0] for path in _tracked(SCRIPTS) if path.parent != SCRIPTS})
    assert top == set(COMMANDS), f"Put a script in the folder of the job it does: {', '.join(folders)}"


def test_every_migration_check_is_named_after_its_migration() -> None:
    journal = json.loads((ROOT / "apps/workspace/migrations/meta/_journal.json").read_text(encoding="utf-8"))
    tags = {entry["tag"] for entry in journal["entries"]}
    checks = {path.stem for path in _tracked(SCRIPTS / "rls-test-db" / "migrations")}
    assert checks
    assert not checks - tags, f"{sorted(checks - tags)} name no migration in the journal"

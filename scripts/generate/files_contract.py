import argparse
import re
import shutil
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / "apps" / "files" / "openapi.json"
CLIENTS = ROOT / "apps" / "files" / "clients"
PYTHON_MODELS = ROOT / "packages" / "agent" / "src" / "agent" / "common" / "files_contract.py"
TYPESCRIPT_SCHEMAS = ROOT / "apps" / "workspace" / "bff" / "files-contract"
CONTROL_CHARACTER = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]")


def control_characters(paths: Sequence[Path]) -> list[str]:
    return [
        f"{path.relative_to(ROOT, walk_up=True)}:{number}"
        for path in paths
        for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), start=1)
        if CONTROL_CHARACTER.search(line)
    ]


def without_control_characters(paths: Sequence[Path]) -> None:
    held = control_characters(paths)
    if held:
        raise SystemExit(
            "A generated contract file holds a control character, which git reads as binary. "
            "Write the pattern in Rust with \\xHH escapes, never \\uHHHH: " + ", ".join(held)
        )


def python_models() -> None:
    codegen = Path(sys.executable).parent / "datamodel-codegen"
    fresh = PYTHON_MODELS.with_name(f".{PYTHON_MODELS.name}")
    try:
        subprocess.run([str(codegen), "--output", str(fresh)], cwd=ROOT, check=True)
        fresh.replace(PYTHON_MODELS)
    finally:
        fresh.unlink(missing_ok=True)


def typescript_schemas(bun: str) -> None:
    subprocess.run([bun, "install", "--frozen-lockfile", "--silent"], cwd=CLIENTS, check=True)
    subprocess.run([bun, "run", "--silent", "generate"], cwd=CLIENTS, check=True, stdout=subprocess.DEVNULL)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=f"Regenerate the file service's clients from {CONTRACT.relative_to(ROOT)}: "
        f"the agent's pydantic models ({PYTHON_MODELS.relative_to(ROOT)}, [tool.datamodel-codegen] in pyproject.toml) "
        f"and the BFF's types and zod schemas ({TYPESCRIPT_SCHEMAS.relative_to(ROOT)}, {CLIENTS.relative_to(ROOT)})."
    )
    parser.parse_args(argv)
    python_models()
    without_control_characters([CONTRACT, PYTHON_MODELS])
    bun = shutil.which("bun")
    if bun is None:
        print("bun is not on PATH, so the TypeScript clients were not generated (task files:clients:check covers them)")
        return
    typescript_schemas(bun)
    without_control_characters(sorted(TYPESCRIPT_SCHEMAS.glob("*.ts")))
    written = f"{PYTHON_MODELS.relative_to(ROOT)} and {TYPESCRIPT_SCHEMAS.relative_to(ROOT)}"
    print(f"Wrote the file service clients to {written}")


if __name__ == "__main__":
    main()

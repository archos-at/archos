import argparse
import shutil
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRACT = ROOT / "apps" / "files" / "openapi.json"
CLIENTS = ROOT / "apps" / "files" / "clients"
PYTHON_MODELS = ROOT / "packages" / "agent" / "src" / "agent" / "common" / "files_contract.py"
TYPESCRIPT_SCHEMAS = ROOT / "apps" / "workspace" / "bff" / "files-contract"


def python_models() -> None:
    codegen = Path(sys.executable).parent / "datamodel-codegen"
    subprocess.run([str(codegen)], cwd=ROOT, check=True)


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
    bun = shutil.which("bun")
    if bun is None:
        print("bun is not on PATH, so the TypeScript clients were not generated (task files:clients:check covers them)")
        return
    typescript_schemas(bun)
    written = f"{PYTHON_MODELS.relative_to(ROOT)} and {TYPESCRIPT_SCHEMAS.relative_to(ROOT)}"
    print(f"Wrote the file service clients to {written}")


if __name__ == "__main__":
    main()

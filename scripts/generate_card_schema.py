import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = REPO_ROOT / "contracts" / "cards" / "schemas.json"
AGENT_SOURCE = REPO_ROOT / "packages" / "agent" / "src"


def generate() -> dict:
    if str(AGENT_SOURCE) not in sys.path:
        sys.path.insert(0, str(AGENT_SOURCE))
    from agent.cards.models import answer_card_adapter

    if not Path(sys.modules["agent"].__file__).resolve().is_relative_to(AGENT_SOURCE):
        raise SystemExit(
            f"agent was imported from {sys.modules['agent'].__file__}, not from {AGENT_SOURCE}: "
            "run `.venv/bin/python scripts/generate_card_schema.py` in this checkout"
        )
    return answer_card_adapter.json_schema()


def write(path: Path = SCHEMA_PATH) -> Path:
    schema = generate()
    contents = json.dumps(schema, indent=2, sort_keys=True) + "\n"
    path.write_text(contents, encoding="utf-8", newline="\n")
    return path


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=f"Regenerate {SCHEMA_PATH.relative_to(SCHEMA_PATH.parents[2])} from the Pydantic card models.",
        epilog="Then run `npm run generate:cards` in apps/workspace.",
    )
    parser.parse_args(argv)
    written = write()
    print(f"Wrote Grid card JSON Schema to {written}")


if __name__ == "__main__":
    main()

import argparse
import json
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "configs" / "places" / "place-words.json"
OUT_PATH = ROOT / "apps" / "workspace" / "bff" / "base-knowledge" / "context" / "place-words.generated.ts"


def render() -> str:
    words = json.loads(SOURCE.read_text(encoding="utf-8"))
    return (
        "// AUTO-GENERATED from configs/places/place-words.json — do not edit; run "
        "`uv run python scripts/generate_place_words.py`\n\n"
        "/** The words that name a Land and say it is asked as the place; law-lookup reads the same file. */\n"
        f"export const PLACE_WORDS = {json.dumps(words, ensure_ascii=False)} as const\n"
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate the BFF's place words from configs/places.")
    parser.add_argument("--check", action="store_true", help="fail when the generated file is stale")
    args = parser.parse_args(argv)
    text = render()
    if args.check:
        current = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.exists() else ""
        if current != text:
            print(f"{OUT_PATH.relative_to(ROOT)} is stale: run `uv run python scripts/generate_place_words.py`")
            return 1
        return 0
    OUT_PATH.write_text(text, encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

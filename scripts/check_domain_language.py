#!/usr/bin/env python3


from __future__ import annotations

import argparse
import importlib.util
import json
import re
import sys
from pathlib import Path

BASELINE = Path("ci/domain_language_baseline.json")
GERMAN = Path("ci/german_stems.json")
COUNTRY_TOKENS = Path("ci/country_tokens.json")
COUNTRY_CHECK = Path(__file__).with_name("check_country_in_code.py")
DOMAIN_FILE = "CONTEXT.md"
PROSE_FILES = ("AGENTS.md", "CONTEXT.md", "VISION.md")

ENTRY = re.compile(r"^\*\*([^*\n]+)\*\*((?: and \*\*[^*\n]+\*\*)*)(?: \([^)]*\))?:", re.MULTILINE)
SECTION = re.compile(r"^## ", re.MULTILINE)
ORIGIN = re.compile(r"^_(?:From|Ours)_: \S", re.MULTILINE)
COPY = re.compile(
    "|".join(
        (
            r"„[^“”\"]{0,200}[“”\"]",
            r"`[^`\n]*`",
            r"(?<!\*)\*(?!\*)[^*\n]+\*(?!\*)",
            r"\]\([^)]*\)",
            r"\{\{?\s*\w+\s*\}?\}",
        )
    )
)
WORD = re.compile(r"[^\W\d_]+")
FOLD = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})


class German:
    def __init__(self, data: dict) -> None:
        self.words = frozenset(data["prose_words"])
        self.stem = re.compile("|".join(data["stems"]))

    def found(self, text: str) -> list[str]:
        hits = []
        for word in WORD.findall(text):
            lowered = word.lower()
            folded = lowered.translate(FOLD)
            if folded != lowered or folded in self.words or self.stem.search(folded):
                hits.append(word)
        return hits


def country_counter(tokens: Path):
    spec = importlib.util.spec_from_file_location("check_country_in_code", COUNTRY_CHECK)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    loaded = module.load_tokens(tokens)
    return lambda text: len(loaded.hits(text))


def entries(text: str) -> list[tuple[str, str]]:
    heads = list(ENTRY.finditer(text))
    found = []
    for index, head in enumerate(heads):
        end = heads[index + 1].start() if index + 1 < len(heads) else len(text)
        section = SECTION.search(text, head.end(), end)
        name = head.group(1) + head.group(2).replace("**", "")
        found.append((name, text[head.end() : section.start() if section else end]))
    return found


def qualified(file: str, name: str) -> str:
    return name if file == DOMAIN_FILE else f"{file}: {name}"


def measure(root: Path, german: German, countries) -> dict:
    texts = {name: (root / name).read_text(encoding="utf-8") for name in PROSE_FILES}
    listed = {file: entries(text) for file, text in texts.items()}
    named = [(file, name) for file, found in listed.items() for name, _ in found]
    prose = {}
    for name, text in texts.items():
        body = COPY.sub(" ", ENTRY.sub(lambda head: " " * len(head.group(0)), text))
        counts = {"german": len(german.found(body)), "country": countries(body)}
        if any(counts.values()):
            prose[name] = counts
    return {
        "german_names": sorted(qualified(file, name) for file, name in named if german.found(name)),
        "country_names": sorted(qualified(file, name) for file, name in named if countries(name)),
        "without_origin": sorted(name for name, body in listed[DOMAIN_FILE] if not ORIGIN.search(body)),
        "prose": prose,
    }


def located(name: str) -> tuple[str, str]:
    file, _, rest = name.partition(": ")
    return (file, rest) if file in PROSE_FILES and rest else (DOMAIN_FILE, name)


def check_names(current: dict, baseline: dict) -> list[str]:
    findings = []
    for listed in current["german_names"]:
        if listed not in baseline.get("german_names", []):
            file, name = located(listed)
            findings.append(
                f"{file}: the entry „{name}“ is named in German. A concept's name is English and holds "
                f"in any country; the German word is copy and follows in parentheses: **English name** (German copy):"
            )
    for name in current["without_origin"]:
        if name not in baseline.get("without_origin", []):
            findings.append(
                f"{DOMAIN_FILE}: the entry „{name}“ does not say where its concept comes from. Add a line "
                f"`_From_: <the standard or product whose concept and word this is>`, or `_Ours_: <why nothing "
                f"that exists fits>` (docs/contributing/naming.md, The concept before the name)."
            )
    for listed in current["country_names"]:
        if listed not in baseline.get("country_names", []):
            file, name = located(listed)
            findings.append(
                f"{file}: the entry „{name}“ is named after one country. Name the concept that holds in "
                f"any country; the country is a record under it."
            )
    for key in ("german_names", "country_names", "without_origin"):
        for name in baseline.get(key, []):
            if name not in current[key]:
                findings.append(f"{DOMAIN_FILE}: „{name}“ no longer counts under {key}; lock it in (run --update).")
    return findings


def check_prose(current: dict, baseline: dict) -> list[str]:
    findings = []
    advice = {
        "german": "Name the concept in English and keep a German word only as copy, in „…“ or italics.",
        "country": "Name the concept, not one country's institution or law: a country is records.",
    }
    allowed_all = baseline.get("prose", {})
    for name in sorted({*current["prose"], *allowed_all}):
        for kind, hint in advice.items():
            count = current["prose"].get(name, {}).get(kind, 0)
            allowed = allowed_all.get(name, {}).get(kind, 0)
            if count > allowed:
                findings.append(f"{name}: {count} {kind} word(s) as concept names, baseline {allowed}. {hint}")
            elif count < allowed:
                findings.append(f"{name}: {kind} words down from {allowed} to {count}; lock it in (run --update).")
    return findings


def tightened(current: dict, baseline: dict) -> dict:
    prose = {}
    for name, allowed in baseline.get("prose", {}).items():
        counts = {kind: min(count, current["prose"].get(name, {}).get(kind, 0)) for kind, count in allowed.items()}
        if any(counts.values()):
            prose[name] = counts
    return {
        "german_names": [name for name in baseline.get("german_names", []) if name in current["german_names"]],
        "country_names": [name for name in baseline.get("country_names", []) if name in current["country_names"]],
        "without_origin": [name for name in baseline.get("without_origin", []) if name in current["without_origin"]],
        "prose": prose,
    }


def write(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Check that the domain language names concepts in English, for any country, with their source."
    )
    parser.add_argument("--update", action="store_true", help=f"Lower {BASELINE} to the tree; never raises an entry.")
    parser.add_argument("--rebaseline", action="store_true", help=f"Record the tree as {BASELINE}; review the diff.")
    args = parser.parse_args(argv)

    root = Path.cwd()
    german = German(json.loads((root / GERMAN).read_text(encoding="utf-8")))
    current = measure(root, german, country_counter(root / COUNTRY_TOKENS))
    baseline = json.loads((root / BASELINE).read_text(encoding="utf-8")) if (root / BASELINE).exists() else {}

    if args.rebaseline:
        write(root / BASELINE, current)
        print(f"Wrote {BASELINE}.")
        return 0
    if args.update:
        write(root / BASELINE, tightened(current, baseline))
        print(f"Lowered {BASELINE}.")
        return 0

    findings = check_names(current, baseline) + check_prose(current, baseline)
    if findings:
        print(f"Domain-language check FAILED ({len(findings)} finding(s)):", file=sys.stderr)
        for finding in findings:
            print(f"  - {finding}", file=sys.stderr)
        return 1
    print(f"Domain-language check passed: {len(entries((root / DOMAIN_FILE).read_text(encoding='utf-8')))} entries.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

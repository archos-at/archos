from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from pathlib import Path

from revision_diff_eval import build
from revision_diff_eval import dev_runs
from revision_diff_eval import engines
from revision_diff_eval import generator_pairs
from revision_diff_eval import golden
from revision_diff_eval import office_pairs
from revision_diff_eval import real_pairs
from revision_diff_eval import score

HERE = Path(__file__).resolve().parents[2]
COMMITTED = HERE / "fixtures" / "committed"
RECORDED = HERE / "fixtures" / "recorded"
DESCRIPTION = "Builds the pairs, runs the engines, and prints the baseline table."
ORDER = (
    engines.ENGINE_ITEMS,
    engines.ENGINE_GEOMETRY,
    engines.ENGINE_COMPARE,
    engines.ENGINE_NOTICE,
    engines.ENGINE_CHANGES,
)


def run(pairs: Sequence[golden.Stored], recorded: Path | None) -> dict[str, list[score.PairScore]]:
    truth = [stored.pair for stored in pairs]
    out: dict[str, list[score.PairScore]] = {}
    for name in ORDER:
        if name in engines.LOCAL:
            reports = [engines.LOCAL[name](stored) for stored in pairs]
        elif recorded is not None and (found := engines.recorded(recorded, name, truth)) is not None:
            reports = found
        else:
            continue
        reports = [report for report in reports if any(page.state != "not_run" for page in report.pages)]
        by_name = {pair.name: pair for pair in truth}
        out[name] = [score.score_pair(by_name[report.pair], report) for report in reports]
    return out


def _cell(value: float | None, form: str, unit: str = "") -> str:
    return "n/a" if value is None else format(value, form) + unit


def table(results: dict[str, list[score.PairScore]]) -> str:
    sums = {name: score.totals(name, scores) for name, scores in results.items()}
    guarding = {name for name, scores in results.items() if any(p.guard for s in scores for p in s.report.places)}
    rows = [
        ("pairs (null)", lambda t: f"{t.pairs} ({t.null_pairs})"),
        ("sheets", lambda t: str(t.sheets)),
        ("all changes found", lambda t: f"{t.found}/{t.changes} ({_cell(t.recall, '.0%')})"),
        ("title block lines seen", lambda t: f"{t.title_block_found}/{t.title_block}"),
        ("guarded changes found", lambda t: f"{t.guarded_found}/{t.guarded} ({_cell(t.guarded_recall, '.0%')})"),
        (
            "guard named on what was found",
            lambda t: f"{t.guard_named}/{t.guarded_found}" if t.engine in guarding else "names none",
        ),
        ("false changes per sheet", lambda t: f"{_cell(t.false_per_sheet, '.2f')} ({t.false_places})"),
        (
            "false changes on null pairs",
            lambda t: f"{t.null_false_places} ({t.null_pairs_with_false} of {t.null_pairs} pairs)",
        ),
        ("placed within 10 mm", lambda t: f"{t.placed}/{t.found} ({_cell(t.placed_share, '.0%')})"),
        ("changes counted twice", lambda t: f"{t.counted_twice}/{t.found}"),
        ("redrawn pages listing changes", lambda t: f"{t.redrawn_listed}/{t.redrawn_pages}"),
        ("median centre offset", lambda t: _cell(t.off_mm_median, ".1f", " mm")),
        (
            "verdicts right",
            lambda t: (
                "answers no marks"
                if not t.marks
                else f"{t.verdicts_right}/{t.marks} ({_cell(t.verdict_accuracy, '.0%')})"
            ),
        ),
        ("pages failed (silent)", lambda t: f"{len(t.failed_pages)} ({t.silent_failures})"),
        ("seconds per page", lambda t: _cell(t.seconds_per_page, ".2f")),
        ("model cost per pair", lambda t: "n/a" if t.cost_per_pair_usd is None else f"${t.cost_per_pair_usd:.4f}"),
    ]
    names = list(sums)
    lines = ["| measure | " + " | ".join(names) + " |", "|---|" + "---|" * len(names)]
    lines += [f"| {label} | " + " | ".join(read(sums[n]) for n in names) + " |" for label, read in rows]
    kinds = sorted({kind for t in sums.values() for kind in t.by_kind})
    for kind in kinds:
        lines.append(
            f"| found: {kind} | "
            + " | ".join(
                f"{sums[n].by_kind.get(kind, (0, 0))[0]}/{sums[n].by_kind.get(kind, (0, 0))[1]}" for n in names
            )
            + " |"
        )
    return "\n".join(lines)


def details(results: dict[str, list[score.PairScore]]) -> str:
    lines = []
    for name, scores in results.items():
        lines.append(f"\n## {name}")
        for s in scores:
            missed = [c.change.id + " " + c.change.what for c in s.changes if not c.found]
            wrong = [f"{mark}: {said} (truth {truth})" for mark, truth, said in s.verdicts if said != truth]
            failed = [f"p{p.page} {p.state} {p.reason or 'no reason given'}" for p in s.failed_pages]
            twice = [f"{c.change.id} in {c.places} places" for c in s.changes if c.places > 1]
            if missed or s.false_places or wrong or failed or twice:
                lines.append(
                    f"- {s.pair.name}: missed {missed or '-'}; false {len(s.false_places)}; "
                    f"verdicts {wrong or '-'}; failed {failed or '-'}; twice {twice or '-'}"
                )
    return "\n".join(lines)


def bars(results: dict[str, list[score.PairScore]]) -> str:
    lines = []
    for name, scores in results.items():
        read = score.bars(score.totals(name, scores))
        lines.append(
            f"- {name}: "
            + "; ".join(f"{b.name} {'✓' if b.met else '✗' if b.met is False else '–'} ({b.reading})" for b in read)
        )
    return "\n".join(lines)


def _record(results: dict[str, list[score.PairScore]], folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, scores in results.items():
        if name not in engines.LOCAL:
            continue
        data = {"engine": name, "reports": [engines.report_json(s.report) for s in scores]}
        (folder / f"{name}.json").write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="revision_diff_eval.runner", description=DESCRIPTION)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("build-committed", help="rebuild fixtures/committed from our generator's plan")
    office = commands.add_parser(
        "build-office", help="build the office-plan pairs and the hand-labelled real pairs, outside the repository"
    )
    office.add_argument(
        "--sources",
        type=Path,
        required=True,
        help="folder holding the files office_pairs.SOURCES and real_pairs.OFFICE name",
    )
    office.add_argument("--out", type=Path, required=True)
    dev = commands.add_parser("record-dev", help="turn the raw answers of a dev run into the recorded reports")
    dev.add_argument("--raw", type=Path, default=RECORDED / "raw")
    dev.add_argument("--pairs", type=Path, default=COMMITTED)
    dev.add_argument("--out", type=Path, default=RECORDED)
    scored = commands.add_parser("score", help="run the local engines, read the recorded ones, print the table")
    scored.add_argument("--pairs", type=Path, default=COMMITTED)
    scored.add_argument("--recorded", type=Path, default=None, help="folder of <engine>.json from dev runs")
    scored.add_argument("--record", type=Path, default=None, help="write the local engines' reports here")
    scored.add_argument("--details", action="store_true")
    args = parser.parse_args(argv)

    if args.command == "build-committed":
        stored = build.build_all(generator_pairs.SPECS, {generator_pairs.SOURCE: generator_pairs.plan()}, COMMITTED)
        stored += real_pairs.write_committed(COMMITTED)
        print(f"{len(stored)} pairs in {COMMITTED}")
    elif args.command == "build-office":
        sources = {s.key: (args.sources / s.file).read_bytes() for s in office_pairs.SOURCES}
        stored = build.build_all(office_pairs.SPECS, sources, args.out)
        stored += real_pairs.write_office(args.sources, args.out)
        print(f"{len(stored)} pairs in {args.out}")
    elif args.command == "record-dev":
        pages = {stored.pair.name: stored.pair.pages for stored in golden.load(args.pairs)}
        dev_runs.record(args.raw, args.out, pages)
        print(f"recorded {sorted(p.name for p in args.out.glob('*.json'))} in {args.out}")
    else:
        committed = args.pairs.resolve() == COMMITTED.resolve()
        recorded = args.recorded if args.recorded is not None else (RECORDED if committed else None)
        results = run(golden.load(args.pairs), recorded)
        print(table(results))
        print("\nBars:\n" + bars(results))
        if args.details:
            print(details(results))
        if args.record:
            _record(results, args.record)


if __name__ == "__main__":
    main()

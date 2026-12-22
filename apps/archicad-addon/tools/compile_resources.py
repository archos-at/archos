import argparse
import subprocess
import sys
from pathlib import Path

DEVELOPMENT_ID = "1"
PALETTE = Path(__file__).resolve().parent.parent / "palette"


def values(args: argparse.Namespace) -> dict[str, str]:
    registered = bool(args.developer_id and args.local_id)
    return {
        "{productName}": args.product,
        "{version}": args.addon_version,
        "{versionNumbers}": ",".join([*args.addon_version.split("."), "0"]),
        "{developerId}": args.developer_id if registered else DEVELOPMENT_ID,
        "{localId}": args.local_id if registered else DEVELOPMENT_ID,
        "{englishMark}": "" if registered else " (development build, not for release)",
        "{germanMark}": "" if registered else " (Entwicklungsversion, nicht zur Weitergabe)",
    }


def fill(name: str, replacements: dict[str, str], out: Path) -> Path:
    text = (PALETTE / "resources" / name).read_text(encoding="utf-8")
    for placeholder, value in replacements.items():
        text = text.replace(placeholder, value)
    filled = out / name
    filled.write_text(text, encoding="utf-8")
    return filled


def preprocess(source: Path, devkit: Path, out: Path) -> Path:
    preprocessed = out / f"{source.name}.i"
    subprocess.run(
        [
            "cl", "/nologo", "/X", "/EP", "/P",
            "/I", devkit / "Inc", "/I", devkit / "Modules" / "DGLib", "/I", PALETTE,
            "/DWINDOWS", "/source-charset:utf-8", "/execution-charset:utf-8",
            f"/Fi{preprocessed}", source,
        ],
        check=True,
    )  # fmt: skip
    return preprocessed


def convert(preprocessed: Path, devkit: Path, version: int, out: Path) -> None:
    tools = devkit / "Tools" / "Win"
    images = out / "images"
    images.mkdir(exist_ok=True)
    command = [
        tools / "ResConv.exe", "-m", "r", "-T", "W", "-q", "utf8", "1252", "-w", "2",
        "-p", images, "-i", preprocessed, "-o", out / f"{preprocessed.stem}.rc2",
    ]  # fmt: skip
    if version >= 29:
        command += ["-py", sys.executable, "-sc", tools / "SVGColorChange.py"]
    subprocess.run(command, check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Compiles the Windows resources of the add-on.")
    parser.add_argument("--devkit", type=Path, required=True)
    parser.add_argument("--archicad", type=int, required=True)
    parser.add_argument("--product", required=True)
    parser.add_argument("--addon-version", required=True)
    parser.add_argument("--developer-id", default="")
    parser.add_argument("--local-id", default="")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    replacements = values(args)
    convert(
        preprocess(fill("addon.grc", replacements, args.out), args.devkit, args.out),
        args.devkit,
        args.archicad,
        args.out,
    )
    script = fill("addon.rc2", replacements, args.out)
    folders = [args.devkit / "Inc", args.devkit / "Modules" / "DGLib", args.out]
    included = [part for folder in folders for part in ("/i", folder)]
    subprocess.run(["rc", "/nologo", *included, "/fo", args.out / "addon.res", script], check=True)


if __name__ == "__main__":
    main()

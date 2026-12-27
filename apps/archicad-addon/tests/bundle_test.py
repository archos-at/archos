import argparse
import plistlib
import re
import subprocess
from pathlib import Path

PALETTE = 32500
OLDEST_APPLE_SILICON_SYSTEM = (11,)
ENTRY_POINTS = {"_GetExportedFuncAddrs", "_SetImportedFuncAddrs"}


def said_by(*command: object) -> str:
    return subprocess.run([str(part) for part in command], check=True, capture_output=True, text=True).stdout


def check(holds: bool, what: str) -> None:
    if not holds:
        raise SystemExit(f"FAILED: {what}")
    print(f"ok: {what}")


def version(text: str) -> tuple[int, ...]:
    numbers = [int(one) for one in text.split(".")]
    while numbers and numbers[-1] == 0:
        numbers.pop()
    return tuple(numbers)


def check_program(program: Path, architecture: str, devkit: Path, minimum_system: str) -> None:
    exported = {line.split()[-1] for line in said_by("nm", "-arch", architecture, "-gU", program).splitlines() if line}
    check(exported >= ENTRY_POINTS, f"{architecture}: Archicad finds the entry points")
    libraries = [line.split()[0] for line in said_by("otool", "-arch", architecture, "-L", program).splitlines()[1:]]
    foreign = [one for one in libraries if not one.startswith(("/System/Library/", "/usr/lib/", "@rpath/"))]
    check(foreign == [], f"{architecture}: it needs nothing of the build machine {foreign}")
    provided = {one.name.lower() for one in (devkit / "Frameworks").iterdir()}
    unknown = [one for one in libraries if one.startswith("@rpath/") and one.split("/")[1].lower() not in provided]
    check(unknown == [], f"{architecture}: Archicad brings every framework it needs {unknown}")
    commands = said_by("otool", "-arch", architecture, "-l", program)
    check("LC_RPATH" not in commands, f"{architecture}: it names no folder of the build machine")
    oldest = re.search(r"(?:minos|cmd LC_VERSION_MIN_MACOSX\n.*\n\s+version) ([\d.]+)", commands)
    found = version(oldest[1]) if oldest else ()
    wanted = version(minimum_system)
    if architecture == "arm64":
        wanted = max(wanted, OLDEST_APPLE_SILICON_SYSTEM)
    check(found == wanted, f"{architecture}: it runs from macOS {wanted} on (built for {found})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Checks a built macOS add-on bundle.")
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--architectures", nargs="+", required=True)
    parser.add_argument("--devkit", type=Path, required=True)
    parser.add_argument("--minimum-system", required=True)
    args = parser.parse_args()
    contents = args.bundle / "Contents"

    info = plistlib.loads((contents / "Info.plist").read_bytes())
    program = contents / "MacOS" / info["CFBundleExecutable"]
    check(info["CFBundlePackageType"] == ".APX", "Archicad knows it as an add-on")
    check((contents / "PkgInfo").read_text().strip() == ".APXGSAP", "PkgInfo is the DevKit's")
    check(info["LSMinimumSystemVersion"] == args.minimum_system, "Info.plist names the oldest macOS")
    built_for = said_by("lipo", "-archs", program).split()
    check(sorted(built_for) == sorted(args.architectures), f"it is built for {' and '.join(built_for)}")
    for architecture in args.architectures:
        check_program(program, architecture, args.devkit, args.minimum_system)

    localized = contents / "Resources" / "English.lproj"
    texts = (localized / "Localizable.strings").read_text(encoding="utf-16")
    check("in a palette" in texts and "möchten" in texts, "its texts are there in both languages")
    dialogs = {one.name for one in localized.glob("*.rsrd")}
    check(
        {f"{kind}_{PALETTE}.rsrd" for kind in ("GSDG", "DLGH", "MDID")} <= dialogs,
        f"its palette and its id are there: {sorted(dialogs)}",
    )
    said_by("codesign", "--verify", "--strict", args.bundle)
    print("bundle: passed")


if __name__ == "__main__":
    main()

import argparse
import json
import shutil
import subprocess
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent
IDENTITY = FOLDER.parent.parent / "packages" / "brand" / "identity.json"
SLOTS_PER_ARCHICAD = 3


def entry(**parameters: str) -> str:
    unquoted = {"Type", "Check", "Flags", "AfterInstall"}
    return "; ".join(
        f"{name}: {value}" if name in unquoted else f'{name}: "{value}"' for name, value in parameters.items()
    )


def entries(archicads: list[str], panels: Path, tapir: Path, connector: Path | None) -> str:
    replaced, files, removed = ["[InstallDelete]"], ["[Files]"], ["[UninstallDelete]"]
    for key, archicad in (
        (f"{archicad}:{slot}", archicad) for archicad in archicads for slot in range(SLOTS_PER_ARCHICAD)
    ):
        folder, found = f"{{code:PanelFolder|{key}}}", f"HasArchicad('{key}')"
        replaced.append(entry(Type="filesandordirs", Name=f"{folder}\\cad-connector", Check=found))
        files.append(
            entry(
                Source=str(panels / f"WorkspacePanel_AC{archicad}.apx"),
                DestDir=folder,
                Check=found,
                Flags="ignoreversion",
            )
        )
        files.append(
            entry(
                Source=str(tapir / f"TapirAddOn_AC{archicad}_Win.apx"),
                DestDir=f"{{code:TapirFolder|{key}}}",
                Check=f"NeedsTapir('{key}')",
                AfterInstall="RememberTapir",
                Flags="ignoreversion uninsneveruninstall",
            )
        )
        if connector:
            files.append(
                entry(
                    Source=f"{connector}\\*",
                    DestDir=f"{folder}\\cad-connector",
                    Check=found,
                    Flags="ignoreversion recursesubdirs createallsubdirs",
                )
            )
        removed.append(entry(Type="files", Name=f"{folder}\\installation.json", Check=found))
        removed.append(entry(Type="dirifempty", Name=folder, Check=found))
    return "\n\n".join("\n".join(section) for section in (replaced, files, removed)) + "\n"


def stage(target: Path, generated: str) -> Path:
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    for source in (one for one in (FOLDER / "installer").iterdir() if one.is_file()):
        encoding = "utf-8-sig" if source.suffix in {".iss", ".pas"} else "utf-8"
        (target / source.name).write_text(source.read_text(encoding="utf-8"), encoding=encoding)
    (target / "entries.iss").write_text(generated, encoding="utf-8-sig")
    return target / "setup.iss"


def main() -> None:
    parser = argparse.ArgumentParser(description="Builds the Windows installer with Inno Setup.")
    parser.add_argument("--panels", type=Path, required=True)
    parser.add_argument("--tapir", type=Path, required=True)
    parser.add_argument("--connector", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--registered", action="store_true", help="the add-on carries an id registered with Graphisoft")
    parser.add_argument("--sign-command", help="signs the file named by $f")
    parser.add_argument("--compiler", default="iscc")
    parser.add_argument("--stage-only", action="store_true")
    args = parser.parse_args()

    pins = json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))
    archicads = sorted(pins["devkits"], key=int)
    marks = [] if args.registered else ["development"]
    marks += [] if args.connector else ["without-connector"]
    defines = {
        "ProductName": json.loads(IDENTITY.read_text(encoding="utf-8"))["name"],
        "Version": pins["version"],
        "Mark": f" ({', '.join(marks)})" if marks else "",
        "OutputName": "-".join(["workspace-panel-setup", pins["version"], *marks]),
        "Out": str(args.out.resolve()),
        "Notices": str(FOLDER / "NOTICE"),
        "TapirMajor": pins["tapir"]["version"].split(".")[0],
        "FirstArchicad": archicads[0],
        "LastArchicad": archicads[-1],
        "SlotsPerArchicad": str(SLOTS_PER_ARCHICAD),
    }
    connector = args.connector.resolve() if args.connector else None
    generated = entries(archicads, args.panels.resolve(), args.tapir.resolve(), connector)
    script = stage(args.out / "stage", generated)
    if args.stage_only:
        return
    signing = ["/DSign", f"/Sbuild={args.sign_command}"] if args.sign_command else []
    defined = [f"/D{name}={value}" for name, value in defines.items()]
    # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
    subprocess.run([args.compiler, *defined, *signing, script], check=True)


if __name__ == "__main__":
    main()

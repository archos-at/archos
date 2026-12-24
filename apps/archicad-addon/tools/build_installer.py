import argparse
import json
import shutil
import subprocess
import zipfile
from pathlib import Path

from build_version import add_build_argument
from build_version import version_of_build
from machine_contract import csharp
from machine_contract import release_key_argument
from policy_templates import write_group_policy

FOLDER = Path(__file__).resolve().parent.parent
IDENTITY = FOLDER.parent.parent / "packages" / "brand" / "identity.json"
PROJECT = FOLDER / "installer" / "windows" / "Setup.csproj"
UPDATER = FOLDER / "installer" / "windows" / "updater" / "Updater.csproj"


def facts(pins: dict, version: str, archicads: list[str], marks: list[str], registered: bool) -> str:
    name = json.loads(IDENTITY.read_text(encoding="utf-8"))["name"]
    texts = {
        "ProductName": name,
        "Title": f"{name} in Archicad",
        "Version": version,
        "Mark": f" ({', '.join(marks)})" if marks else "",
        "DefaultWorkspace": pins["defaultWorkspaceUrl"],
    }
    numbers = {
        "FirstArchicad": int(archicads[0]),
        "LastArchicad": int(archicads[-1]),
        "TapirMajor": int(pins["tapir"]["version"].split(".")[0]),
    }
    switches = {"OnlyInDemoMode": not registered}
    german = ", ".join(json.dumps(one) for one in pins["germanEditions"])
    lines = [f"public const string {key} = {json.dumps(value)};" for key, value in texts.items()]
    lines += [f"public const int {key} = {value};" for key, value in numbers.items()]
    lines += [f"public static readonly bool {key} = {str(value).lower()};" for key, value in switches.items()]
    lines.append(f"public static readonly string[] GermanEditions = {{ {german} }};")
    described = {"Title": texts["Title"], "Product": texts["Title"], "Company": name}
    attributes = [
        f"[assembly: System.Reflection.Assembly{key}({json.dumps(value)})]" for key, value in described.items()
    ]
    members = "\n".join(f"        {line}" for line in lines)
    return (
        "\n".join(attributes)
        + f"\nnamespace PanelSetup\n{{\n    internal static class Facts\n    {{\n{members}\n    }}\n}}\n"
    )


def compile_program(stage: Path, version: str, name: str, project: Path = PROJECT, **more: str | Path) -> Path:
    out = stage / name
    properties = {
        "Facts": stage / "Facts.g.cs",
        "Contract": stage / "Contract.g.cs",
        "Version": version,
        **more,
        "GenerateAssemblyTitleAttribute": "false",
        "GenerateAssemblyProductAttribute": "false",
        "GenerateAssemblyCompanyAttribute": "false",
        "BaseIntermediateOutputPath": f"{(stage / 'obj' / name).as_posix()}/",
    }
    named = [f"-p:{key}={value}" for key, value in properties.items()]
    # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
    subprocess.run(
        ["dotnet", "build", project, "-c", "Release", "-v", "quiet", "-nologo", "-o", out, *named], check=True
    )
    return next(out.glob("*.exe"))


def pack(
    target: Path, archicads: list[str], panels: Path, tapir: Path, connector: Path | None, app: dict[str, Path]
) -> None:
    files = {f"panels/WorkspacePanel_AC{one}.apx": panels / f"WorkspacePanel_AC{one}.apx" for one in archicads}
    files |= {f"tapir/TapirAddOn_AC{one}_Win.apx": tapir / f"TapirAddOn_AC{one}_Win.apx" for one in archicads}
    files |= {f"app/{name}": source for name, source in app.items()}
    files["app/NOTICE"] = FOLDER / "NOTICE"
    files["app/set_tapir_online_checks.ps1"] = FOLDER / "installer" / "set_tapir_online_checks.ps1"
    for one in sorted(connector.rglob("*")) if connector else ():
        if one.is_file():
            files[f"connector/{one.relative_to(connector).as_posix()}"] = one
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, source in files.items():
            archive.write(source, name)


def sign(command: list[str] | None, program: Path) -> None:
    if command:
        # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
        subprocess.run([*command, program.resolve()], check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Builds the Windows installer, one program that carries everything.")
    parser.add_argument("--panels", type=Path, required=True)
    parser.add_argument("--tapir", type=Path, required=True)
    parser.add_argument("--connector", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--registered", action="store_true", help="the add-on carries an id registered with Graphisoft")
    parser.add_argument("--sign-with", type=Path, help="a PowerShell script that signs the file it is given")
    parser.add_argument("--pictures", action="store_true", help="also build a program that draws every screen")
    parser.add_argument(
        "--release-key",
        type=release_key_argument,
        action="append",
        default=[],
        metavar="KEYID=PEM",
        help="for a build that tests take: its updater also trusts releases signed with this key",
    )
    add_build_argument(parser)
    args = parser.parse_args()

    pins = json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))
    version = version_of_build(pins["version"], args.build)
    archicads = sorted(pins["devkits"], key=int)
    marks = [] if args.registered else ["development"]
    marks += [] if args.connector else ["without-connector"]
    file_marks = marks + ([] if args.sign_with else ["unsigned"])
    signing = ["pwsh", "-NoProfile", "-File", str(args.sign_with.resolve())] if args.sign_with else None
    stage = (args.out / "stage").resolve()
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir(parents=True)
    (stage / "Facts.g.cs").write_text(facts(pins, version, archicads, marks, args.registered), encoding="utf-8")
    (stage / "Contract.g.cs").write_text(csharp(args.release_key), encoding="utf-8")

    remover = compile_program(stage, version, "remover")
    updater = compile_program(stage, version, "updater", UPDATER)
    for program in (remover, updater):
        sign(signing, program)
    policy = stage / "policy"
    write_group_policy(policy)
    app = {"remove.exe": remover, "updater.exe": updater}
    app |= {f"policy/{one.relative_to(policy).as_posix()}": one for one in sorted(policy.rglob("*")) if one.is_file()}
    payload = stage / "payload.zip"
    pack(payload, archicads, args.panels, args.tapir, args.connector, app)
    program = compile_program(stage, version, "full", Payload=payload)
    if args.pictures:
        shutil.copy(compile_program(stage, version, "pictures", Pictures="true"), args.out / "pictures.exe")
    name = json.loads(IDENTITY.read_text(encoding="utf-8"))["name"]
    target = args.out / "-".join(file_marks) / f"{name}-in-Archicad-{version}.exe"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(program, target)
    sign(signing, target)


if __name__ == "__main__":
    main()

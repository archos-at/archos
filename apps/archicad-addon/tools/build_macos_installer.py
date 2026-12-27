import argparse
import base64
import json
import re
import shlex
import shutil
import subprocess
from pathlib import Path
from xml.sax.saxutils import escape

from build_version import add_build_argument
from build_version import version_of_build
from machine_contract import release_key_argument
from policy_templates import configuration_profile

FOLDER = Path(__file__).resolve().parent.parent
IDENTITY = FOLDER.parent.parent / "packages" / "brand" / "identity.json"
SOURCES = FOLDER / "installer" / "macos"
PROCESSORS = ("arm64", "x86_64")
PREVIEW_ONLY = 'class="preview"'
UPDATES_ONLY = 'class="updates"'
TEAM = re.compile(r"^Developer ID Installer: .+ \(([A-Z0-9]{10})\)$")
INSTALLED_AT = "/Library/Application Support/WorkspacePanel"
DISTRIBUTION = """<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
    <title>{title}</title>
    <welcome file="welcome.html"/>
    <conclusion file="conclusion.html"/>
    <background file="background.png" mime-type="image/png" alignment="bottomleft" scaling="none"/>
    <background-darkAqua file="background-dark.png" mime-type="image/png" alignment="bottomleft" scaling="none"/>
    <options customize="never" require-scripts="false" rootVolumeOnly="true" hostArchitectures="{processors}"/>
    <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
    <volume-check><allowed-os-versions><os-version min="10.15"/></allowed-os-versions></volume-check>
    <choices-outline><line choice="everything"/></choices-outline>
    <choice id="everything" title="{title}"><pkg-ref id="{identifier}"/></choice>
    <pkg-ref id="{identifier}" version="{version}" onConclusion="none">component.pkg</pkg-ref>
</installer-gui-script>
"""


def run(*command: str | Path) -> None:
    # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
    subprocess.run(command, check=True)


def team_of(identity: str | None) -> str:
    """The team the package is signed for, which the computer's updater holds later packages to; none when unsigned."""
    if identity is None:
        return ""
    if not (found := TEAM.match(identity)):
        raise SystemExit(
            f"Name the signing identity in full, as 'Developer ID Installer: Name (TEAM)', not {identity!r}."
        )
    return found.group(1)


def stage_for_it(payload: Path, settings: dict[str, str], release_keys: list[tuple[str, bytes]]) -> None:
    """What IT deploys the office's settings with, and for a build that tests take, the release keys it also trusts."""
    (payload / "policy").mkdir()
    (payload / "policy" / f"{settings['package_id']}.mobileconfig").write_bytes(configuration_profile())
    if release_keys:
        keys = {key_id: base64.b64encode(key).decode() for key_id, key in release_keys}
        (payload / "release-keys.json").write_text(json.dumps(keys), encoding="utf-8")


def stage(target: Path, settings: dict[str, str], panels: Path, tapir: Path, connector: Path | None) -> None:
    shutil.rmtree(target, ignore_errors=True)
    scripts, payload = target / "scripts", target / "payload"
    scripts.mkdir(parents=True)
    payload.mkdir()
    for name in ("preinstall", "postinstall"):
        shutil.copy(SOURCES / name, scripts)
    for name in ("uninstall.sh", "set_tapir_online_checks.js"):
        shutil.copy(SOURCES / name, payload)
    shutil.copy(FOLDER / "NOTICE", payload)
    text = "".join(f"{name}={shlex.quote(value)}\n" for name, value in settings.items())
    for folder in (scripts, payload):
        shutil.copy(SOURCES / "archicad.sh", folder)
        shutil.copy(SOURCES / "install_record.sh", folder)
        (folder / "settings.sh").write_text(text, encoding="utf-8")
    for archicad in range(int(settings["first_archicad"]), int(settings["last_archicad"]) + 1):
        bundle, archive = f"WorkspacePanel_AC{archicad}.bundle", f"TapirAddOn_AC{archicad}_Mac.zip"
        shutil.copytree(panels / bundle, scripts / "panels" / bundle, symlinks=True)
        (scripts / "tapir").mkdir(exist_ok=True)
        shutil.copy(tapir / archive, scripts / "tapir")
    for processor in PROCESSORS if connector else ():
        shutil.copytree(connector / processor / "cad-connector", scripts / "connector" / processor, symlinks=True)


def write_pages(target: Path, name: str, title: str, registered: bool, updates: bool) -> None:
    dropped = ([PREVIEW_ONLY] if registered else []) + ([] if updates else [UPDATES_ONLY])
    for folder in sorted((SOURCES / "pages").iterdir()):
        localized = target / f"{folder.name}.lproj"
        localized.mkdir(parents=True)
        for page in folder.iterdir():
            lines = page.read_text(encoding="utf-8").splitlines(keepends=True)
            text = "".join(line for line in lines if not any(mark in line for mark in dropped))
            (localized / page.name).write_text(
                text.replace("{productName}", name).replace("{title}", title), encoding="utf-8"
            )
    for picture in (SOURCES / "art").iterdir():
        shutil.copy(picture, target)


def build(stage_folder: Path, target: Path, title: str, settings: dict[str, str], sign: str | None) -> None:
    identifier, version = settings["package_id"], settings["package_version"]
    component = stage_folder / "component.pkg"
    distribution = stage_folder / "distribution.xml"
    distribution.write_text(
        DISTRIBUTION.format(
            title=escape(title), processors=",".join(PROCESSORS), identifier=identifier, version=version
        ),
        encoding="utf-8",
    )
    contents = ["--root", stage_folder / "payload", "--scripts", stage_folder / "scripts"]
    named = ["--identifier", identifier, "--version", version, "--install-location", INSTALLED_AT]
    run("pkgbuild", *contents, *named, component)
    signing = ["--sign", sign, "--timestamp"] if sign else []
    sources = ["--distribution", distribution, "--resources", stage_folder / "resources"]
    run("productbuild", *sources, "--package-path", stage_folder, *signing, target)


def main() -> None:
    parser = argparse.ArgumentParser(description="Builds the macOS installer package.")
    parser.add_argument("--panels", type=Path, required=True)
    parser.add_argument("--tapir", type=Path, required=True)
    parser.add_argument("--connector", type=Path, help="holds arm64/cad-connector and x86_64/cad-connector")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--registered", action="store_true", help="the add-on carries an id registered with Graphisoft")
    parser.add_argument("--signing-identity", help="a Developer ID Installer certificate in the keychain")
    parser.add_argument("--stage-only", action="store_true")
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
    identity = json.loads(IDENTITY.read_text(encoding="utf-8"))
    version = version_of_build(pins["version"], args.build)
    archicads = sorted(pins["devkits"], key=int)
    marks = [] if args.registered else ["development"]
    marks += [] if args.connector else ["without-connector"]
    marks += [] if args.signing_identity else ["unsigned"]
    settings = {
        "product_name": identity["name"],
        "package_id": ".".join([*reversed(identity["domain"].split(".")), "workspace-panel"]),
        "package_version": version,
        "default_workspace": pins["defaultWorkspaceUrl"],
        "tapir_major": pins["tapir"]["version"].split(".")[0],
        "first_archicad": archicads[0],
        "last_archicad": archicads[-1],
        "package_team": team_of(args.signing_identity),
    }
    folder = args.out / "stage"
    stage(folder, settings, args.panels, args.tapir, args.connector)
    stage_for_it(folder / "payload", settings, args.release_key)
    if args.stage_only:
        return
    title = f"{identity['name']} in Archicad"
    write_pages(folder / "resources", identity["name"], title, args.registered, args.connector is not None)
    target = args.out / "-".join(marks) / f"{identity['name']}-in-Archicad-{version}.pkg"
    target.parent.mkdir(parents=True, exist_ok=True)
    build(folder, target, title, settings, args.signing_identity)


if __name__ == "__main__":
    main()

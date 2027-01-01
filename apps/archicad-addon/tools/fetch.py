import argparse
import hashlib
import json
import shutil
import stat
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

HERE = "macos" if sys.platform == "darwin" else "windows"
FOLDER = Path(__file__).resolve().parent.parent
DEVKIT_URL = "https://github.com/GRAPHISOFT/archicad-api-devkit/releases/download/{release}/API.Development.Kit.{system}.{release}.zip"
TAPIR_URL = "https://github.com/ENZYME-APD/tapir-archicad-automation/releases/download/{version}/{name}"
TAPIR_SCHEMA_URL = (
    "https://raw.githubusercontent.com/ENZYME-APD/tapir-archicad-automation/{version}/docs/archicad-addon/{name}"
)
WAITS = (2, 10, 30)


def copy_from(url: str, target: Path) -> None:
    for wait in (*WAITS, None):
        try:
            # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
            with urllib.request.urlopen(url, timeout=60) as response, target.open("wb") as file:
                shutil.copyfileobj(response, file)
            return
        except urllib.error.HTTPError:
            raise
        except OSError as error:
            if wait is None:
                raise
            print(f"{url}: {error}. Trying again in {wait} s.", file=sys.stderr)
            time.sleep(wait)


def download(url: str, sha256: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        partial = target.with_name(f"{target.name}.part")
        copy_from(url, partial)
        partial.replace(target)
    with target.open("rb") as file:
        found = hashlib.file_digest(file, "sha256").hexdigest()
    if found != sha256:
        target.unlink()
        raise SystemExit(f"{url}\nexpected sha256 {sha256}\nfound           {found}")
    print(f"{found}  {target}")


def extract(archive: Path, folder: str, target: Path) -> None:
    with zipfile.ZipFile(archive) as opened:
        for entry in opened.infolist():
            if not entry.filename.startswith(folder):
                continue
            mode = entry.external_attr >> 16
            if stat.S_ISLNK(mode):
                link = target / entry.filename
                link.parent.mkdir(parents=True, exist_ok=True)
                link.unlink(missing_ok=True)
                link.symlink_to(opened.read(entry).decode())
                continue
            extracted = Path(opened.extract(entry, target))
            if mode & stat.S_IXUSR and extracted.is_file():
                extracted.chmod(0o755)


def fetch_devkit(pins: dict, system: str, archicad: str, out: Path) -> None:
    pin = pins["devkits"][archicad]
    archive = out / f"devkit-{archicad}.zip"
    url = DEVKIT_URL.format(system="MAC" if system == "macos" else "WIN", release=pin["release"])
    download(url, pin["macosSha256" if system == "macos" else "sha256"], archive)
    extract(archive, "Support/", out / f"devkit-{archicad}")


def fetch_tapir(pins: dict, system: str, archicad: str, out: Path) -> None:
    pin = pins["tapir"]
    name = f"TapirAddOn_AC{archicad}_{'Mac.zip' if system == 'macos' else 'Win.apx'}"
    sha256 = pin["macosSha256" if system == "macos" else "sha256"][archicad]
    download(TAPIR_URL.format(version=pin["version"], name=name), sha256, out / name)


def tapir_schema_folder(version: str) -> Path:
    return Path.home() / ".cache" / "tapir-schemas" / version


def fetch_tapir_schemas(pins: dict) -> None:
    pin = pins["tapir"]
    for version, files in {pin["version"]: pin["schemaSha256"], **pin["olderSchemaSha256"]}.items():
        for name, sha256 in files.items():
            download(TAPIR_SCHEMA_URL.format(version=version, name=name), sha256, tapir_schema_folder(version) / name)


def main() -> None:
    parser = argparse.ArgumentParser(description="Downloads a pinned dependency and checks its SHA-256.")
    what = parser.add_subparsers(dest="what", required=True)
    for name in ("devkit", "tapir"):
        one = what.add_parser(name)
        one.add_argument("archicad", nargs="+")
        one.add_argument("--system", choices=["windows", "macos"], default=HERE)
        one.add_argument("--out", type=Path, required=True)
    what.add_parser("tapir-schemas", help="Tapir's published JSON schemas, which the simulator holds itself to")
    args = parser.parse_args()
    pins = json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))
    if args.what == "tapir-schemas":
        fetch_tapir_schemas(pins)
        return
    fetch = fetch_devkit if args.what == "devkit" else fetch_tapir
    for archicad in args.archicad:
        fetch(pins, args.system, archicad, args.out)


if __name__ == "__main__":
    main()
